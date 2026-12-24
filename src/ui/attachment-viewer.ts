import { imageSrc, type Attachments } from '../lib/attachments';
import { uiText } from '../lib/i18n';
import { button, el } from './elements';

// 表紙を選んでいないときも、枚数のボタンから1枚目を開ける。
export function showAttachments({ images, cover }: Attachments, start = cover ?? 0) {
  const viewer = el('dialog', 'dialog attached-viewer');
  viewer.setAttribute('aria-label', uiText('添付画像を表示', 'View images'));
  const photo = el('img');
  const count = el('span', 'attached-count');
  count.setAttribute('aria-live', 'polite');
  const controls = el('div', 'attached-controls');
  let at = start;

  const show = (step: number) => {
    at = (at + step + images.length) % images.length;
    photo.alt = uiText('添付画像 ', 'Attachment ') + (at + 1);
    photo.src = imageSrc(images[at]);
    count.textContent = at + 1 + ' / ' + images.length;
  };

  if (images.length > 1) {
    controls.append(
      button(uiText('前へ', 'Previous'), 'button secondary small', () => show(-1)),
      count,
      button(uiText('次へ', 'Next'), 'button secondary small', () => show(1)),
    );
    viewer.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        show(event.key === 'ArrowLeft' ? -1 : 1);
      }
    });
  }
  controls.append(button(uiText('閉じる', 'Close'), 'button secondary small', () => viewer.close()));
  viewer.append(photo, controls);

  viewer.addEventListener('close', () => viewer.remove(), { once: true });
  viewer.addEventListener('click', (event) => {
    if (event.target === viewer) viewer.close();
  });

  document.body.append(viewer);
  show(0);
  viewer.showModal();
  return viewer;
}
