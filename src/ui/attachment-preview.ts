import { imageSrc, type Attachments } from '../lib/attachments';
import { uiText } from '../lib/i18n';
import { button, el, icon } from './elements';
import { releaseFileThumbnails } from './file-preview';
import { releaseAttachmentCover, watchAttachmentCover } from './attachment-cover';
import { artworkCovers } from '../integrations/artwork';

export function releaseCardImages(container: HTMLElement) {
  releaseFileThumbnails(container);
  artworkCovers?.release(container);
  for (const open of container.querySelectorAll('.attached-preview')) releaseAttachmentCover(open);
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

  const preview = watchAttachmentCover(
    open,
    load,
    frame && { display: displayCover, clear: clearCover, unavailable },
  );

  function displayCover(files: Attachments) {
    if (!frame || !preview.near() || !open.isConnected || cover === undefined || frame.querySelector('img'))
      return;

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
    if (frame && preview.near() && open.isConnected)
      frame.textContent = uiText('画像を読み込めません', 'Image unavailable');
  }

  function clearCover() {
    frame?.querySelector('img')?.removeAttribute('src');
    frame?.replaceChildren();
  }

  async function openViewer() {
    if (open.hasAttribute('aria-busy')) return;
    const wasNear = preview.near();

    // 検索結果が切り替わったり、利用者が別の画面へ移った後に開かない。
    function stillHere() {
      if (!preview.active() || (wasNear && !preview.near())) return false;
      if (open.closest('dialog:not([open])')) return false;
      return Array.from(document.querySelectorAll('dialog[open]')).every((box) => box.contains(open));
    }

    open.setAttribute('aria-busy', 'true');
    try {
      const files = await preview.read();
      if (!stillHere()) return;

      displayCover(files);
      show(files);
    } catch {
      if (stillHere()) reportError();
    } finally {
      open.removeAttribute('aria-busy');
    }
  }

  return open;
}
