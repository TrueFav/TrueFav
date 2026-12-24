import { attachmentSummary } from '../lib/attachment-summary';
import { imageSrc } from '../lib/attachments';
import { cardHeading } from '../lib/card-heading';
import { remoteCardThumbnails, type ThumbnailAccess } from '../lib/card-thumbnails';
import { fetchPageDetails } from '../lib/page-details';
import { canReadPage } from '../lib/page-read-access';
import { changeReadingCopy, readReadingCopy, type ReadingCopy } from '../lib/reading-copy';
import { fetchReadingImage, ReadingImageError } from '../lib/reading-image';
import { readingLabel as label } from '../lib/reading-labels';
import type { Favorite } from '../lib/types';
import { prepareImage } from './attachments';
import { button, el } from './elements';
import './styles/offline-reading.css';

type Operation = 'article' | 'image' | 'remove';
const normalPreviews = () => ({ web: true, linked: true, x: true, phixiv: false });

// 開くだけでは外部へアクセスしない。取得先を示した上で本文と画像を別々に保存する。
export function appendOfflineReading(
  parent: HTMLElement,
  card: Favorite,
  hasArticle: boolean,
  access: () => ThumbnailAccess = normalPreviews,
) {
  const { note, file } = cardHeading(card);
  if (note || file || card.deletedAt || card.trashedAt || card.purged) return;
  const hasImage = !!attachmentSummary(card);
  const block = el('details', 'offline-reading');
  const heading = el('summary', '', label.open());
  const body = el('div', 'offline-controls');
  const status = el('p', 'offline-status');
  status.setAttribute('role', 'status');
  const content = el('div', 'offline-content');
  block.append(heading, body, status, content);
  parent.append(block);
  let copy: ReadingCopy | undefined;
  let busy = false;

  function render() {
    body.replaceChildren();
    content.replaceChildren();
    heading.textContent = copy ? label.ready() : label.open();
    const url = remoteCardThumbnails(card, access())[0];
    const getText = !hasArticle && !copy?.article && canReadPage(card);
    const getImage = !!url && !copy?.image;
    if (getText || getImage || copy) body.append(el('p', '', label.local()));
    if (hasArticle || hasImage) body.append(el('p', '', label.existing()));
    if (!url && !hasImage && !copy?.image) body.append(el('p', '', label.absent()));
    function addAction(operation: Operation, text: string, source?: string) {
      const row = el('div', 'offline-option');
      const save = button(
        text,
        'button secondary offline-' + operation,
        () => void run(operation, save, source),
      );
      row.append(save);
      if (source) row.append(el('small', '', label.source(new URL(source).hostname)));
      body.append(row);
    }
    if (getText) addAction('article', label.text(), card.url);
    if (getImage) addAction('image', label.preview(), url);
    if (!copy) return;
    addAction('remove', label.remove());
    if (copy.image) {
      const image = el('img');
      image.src = imageSrc(copy.image);
      image.alt = cardHeading(card).title;
      content.append(image);
    }
    if (copy.article) {
      if (copy.article.truncated) content.append(el('small', '', label.clipped()));
      content.append(el('p', 'offline-text', copy.article.text));
    }
  }

  async function run(operation: Operation, target: HTMLButtonElement, source?: string) {
    if (busy || !target.isConnected) return;
    const controller = new AbortController();
    const dialog = block.closest('dialog');
    const stop = () => controller.abort();
    dialog?.addEventListener('close', stop, { once: true });
    const active = () => target.isConnected && !controller.signal.aborted;
    busy = true;
    for (const b of body.querySelectorAll('button')) b.disabled = true;
    status.textContent = label.saving();
    try {
      let addition: Parameters<typeof changeReadingCopy>[2];
      if (operation !== 'remove' && !navigator.onLine) {
        status.textContent = label.offline();
        return;
      }
      if (operation === 'article') {
        const result = await fetchPageDetails(card.url, controller.signal);
        if (!result?.article) {
          status.textContent = label.article();
          return;
        }
        addition = { article: result.article };
      }
      if (operation === 'image') {
        if (!source) return;
        const file = await fetchReadingImage(card, access(), source, controller.signal);
        if (!active()) return;
        try {
          const { data } = await prepareImage(file);
          addition = { image: { url: source, data } };
        } catch {
          status.textContent = label.format();
          return;
        }
      }
      if (!active()) return;
      copy = await changeReadingCopy(card, copy?.revision, addition);
      status.textContent = '';
      render();
      heading.focus({ preventScroll: true });
    } catch (error) {
      status.textContent = error instanceof ReadingImageError ? label[error.reason]() : label.storage();
    } finally {
      busy = false;
      dialog?.removeEventListener('close', stop);
      for (const b of body.querySelectorAll('button')) b.disabled = false;
      if (active() && operation !== 'remove' && status.textContent) {
        const retry = button(label.retry(), 'button secondary', () => void run(operation, target, source));
        status.append(retry);
      }
    }
  }

  void readReadingCopy(card)
    .then((saved) => {
      copy = saved;
      render();
    })
    .catch(() => (status.textContent = label.storage()));
}
