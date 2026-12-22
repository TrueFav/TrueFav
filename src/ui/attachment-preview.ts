import { imageSrc, type Attachments } from '../lib/attachments';
import { uiText } from '../lib/i18n';
import { button, el, icon } from './elements';
import { releaseFileThumbnails } from './file-preview';
import { artworkCovers } from '../integrations/artwork';

// 全件の画像を先に読み込んでから img.loading に任せると、画面外の画像もメモリに残る。
// 表紙のボタンが画面に近づいたときだけ読み込み、遠ざかったら画像を取り除く。
const previews = new WeakMap<Element, (near: boolean) => void>();
let observer: IntersectionObserver | undefined;

function watchCover(open: HTMLButtonElement) {
  if (typeof IntersectionObserver === 'undefined') {
    queueMicrotask(() => previews.get(open)?.(true));
    return;
  }

  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) previews.get(entry.target)?.(entry.isIntersecting);
    },
    { rootMargin: '400px 0px' },
  );
  observer.observe(open);
}

export function releaseCardImages(container: HTMLElement) {
  releaseFileThumbnails(container);
  artworkCovers?.release(container);
  for (const open of container.querySelectorAll('.attached-preview')) {
    observer?.unobserve(open);
    previews.get(open)?.(false);
    previews.delete(open);
  }
}

export function attachmentPreview(
  { count, cover }: { count: number; cover?: number },
  load: () => Promise<Attachments>,
  show: (files: Attachments) => void,
  reportError: () => void,
) {
  const open = button('', 'attached-preview' + (cover === undefined ? ' compact' : ''), openViewer);
  open.setAttribute('aria-haspopup', 'dialog');
  open.setAttribute('aria-label', uiText('添付画像を表示（', 'View images (') + count + uiText('枚）', ')'));

  const frame = cover === undefined ? undefined : el('span', 'attached-cover');
  const badge = el('span', 'attached-badge');
  badge.append(icon('image'), uiText('添付 ', 'Images: ') + count + uiText('枚', ''));
  if (frame) open.append(frame);
  open.append(badge);

  let near = false;
  let pending: Promise<Attachments> | undefined;

  // 読み込み中に押されたら同じ結果を使う。表示後は、表紙以外の画像を保持しない。
  function read() {
    if (pending) return pending;
    pending = load().finally(() => {
      pending = undefined;
    });
    return pending;
  }

  function displayCover(files: Attachments) {
    if (!frame || !near || !open.isConnected || cover === undefined || frame.querySelector('img')) return;

    const image = el('img');
    image.alt = '';
    image.decoding = 'async';
    image.onload = () => {
      // 遠くへスクロールして画像を外しても、カードの高さとスクロール位置を保つ。
      if (image.parentNode === frame)
        frame.style.aspectRatio = image.naturalWidth + ' / ' + image.naturalHeight;
    };
    image.onerror = () => {
      if (image.parentNode === frame) unavailable();
    };
    image.src = imageSrc(files.images[cover]);
    frame.replaceChildren(image);
  }

  function unavailable() {
    if (frame && near && open.isConnected)
      frame.textContent = uiText('画像を読み込めません', 'Image unavailable');
  }

  function update(visible: boolean) {
    near = visible;
    if (!near) {
      frame?.querySelector('img')?.removeAttribute('src');
      frame?.replaceChildren();
      return;
    }
    void read().then(displayCover).catch(unavailable);
  }

  async function openViewer() {
    if (open.hasAttribute('aria-busy')) return;
    const wasNear = near;

    // 検索結果が切り替わったり、利用者が別の画面へ移った後に開かない。
    function stillHere() {
      if (!previews.has(open) || !open.isConnected || (wasNear && !near)) return false;
      if (open.closest('dialog:not([open])')) return false;
      return Array.from(document.querySelectorAll('dialog[open]')).every((box) => box.contains(open));
    }

    open.setAttribute('aria-busy', 'true');
    try {
      const files = await read();
      if (!stillHere()) return;

      displayCover(files);
      show(files);
    } catch {
      if (stillHere()) reportError();
    } finally {
      open.removeAttribute('aria-busy');
    }
  }

  previews.set(open, update);
  if (frame) watchCover(open);
  return open;
}
