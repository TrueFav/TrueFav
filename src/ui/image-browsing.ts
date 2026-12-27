import { layoutText as text } from '../integrations/layouts/labels';
import { imageSrc, type Attachments } from '../lib/attachments';
import { swipeDirection } from '../lib/card-browse';
import { el, iconButton } from './elements';

interface LocalImages {
  count: number;
  cover?: number;
  read(): Promise<Attachments>;
}
const local = new WeakMap<HTMLElement, LocalImages>();

// 一覧が実際に使うプレビューだけをたどる。アバター・本文中の画像・外部プレイヤーは対象外。
const previews =
  '.media-frame img, .page-image-preview img, .pixiv-preview img, .file-thumbnail img, .open img.preview';
interface Slide {
  row: HTMLElement;
  source?: HTMLImageElement;
  alt: string;
  read(): Promise<string | undefined>;
}

export function browseButton(row: HTMLElement, files?: LocalImages) {
  if (files) local.set(row, files);
  else local.delete(row);
  const button = iconButton(text.view(), 'expand', () => browse(row));
  button.classList.add('browse-images');
  button.setAttribute('aria-haspopup', 'dialog');
  return button;
}

function slides(grid: HTMLElement) {
  const items: Slide[] = [];
  for (const row of grid.querySelectorAll<HTMLElement>('article')) {
    const files = local.get(row);
    if (files) {
      // 表紙を先頭にする。移動したカードの添付だけを端末内から読み出す。
      const order = Array.from({ length: files.count }, (_, i) => i);
      const cover = files.cover ?? 0;
      if (cover > 0 && cover < order.length) order.unshift(...order.splice(cover, 1));
      for (const i of order) {
        items.push({
          row,
          alt: text.view(),
          async read() {
            const file = (await files.read()).images[i];
            return file && imageSrc(file);
          },
        });
      }
    }
    for (const image of row.querySelectorAll<HTMLImageElement>(previews)) {
      if (files && image.matches('.open img.preview:not(.remote-thumbnail)')) continue;
      if (!image.hasAttribute('src') || image.hasAttribute('data-lookup')) continue;
      if (row.querySelector('truefav-preview[data-loaded]') && !image.getClientRects().length) continue;
      items.push({
        row,
        source: image,
        alt: image.alt,
        async read() {
          if (row.contains(image)) return image.currentSrc || image.getAttribute('src') || undefined;
        },
      });
    }
  }
  return items;
}

export function enableImageBrowsing(grid: HTMLElement) {
  grid.addEventListener(
    'click',
    (event) => {
      if (
        !grid.hasAttribute('data-visual') ||
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const image = event.target;
      if (!(image instanceof HTMLImageElement) || !image.matches(previews + ', .attached-cover img')) return;
      const row = image.closest('article');
      if (
        !row ||
        !row.querySelector('.browse-images') ||
        image.hasAttribute('data-lookup') ||
        !image.hasAttribute('src')
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      browse(row, image);
    },
    true,
  );
}

function browse(row: HTMLElement, image?: HTMLImageElement) {
  const grid = row.closest<HTMLElement>('[data-visual]');
  if (!grid) return;
  const images = slides(grid);
  const start = images.findIndex((item) => item.row === row && (!image || item.source === image));
  const at = start === -1 ? images.findIndex((item) => item.row === row) : start;
  if (at >= 0) showImages(images, at, grid);
}

function showImages(images: Slide[], at: number, grid: HTMLElement) {
  const box = el('dialog', 'image-browser');
  box.setAttribute('aria-label', text.view());
  const frame = el('div', 'image-stage');
  const count = el('span');
  count.setAttribute('aria-live', 'polite');
  const bar = el('div', 'image-browser-controls');
  const close = iconButton(text.close(), 'close', () => box.close());
  const previous = iconButton(text.previous(), 'chevron', () => show(-1));
  const next = iconButton(text.next(), 'chevron', () => show(1));
  if (images.length > 1) bar.append(previous, count, next);
  bar.append(close);
  box.append(frame, bar);

  let turn = 0;
  function show(step: number) {
    const request = ++turn;
    at = (at + step + images.length) % images.length;
    const item = images[at];
    count.textContent = at + 1 + ' / ' + images.length;
    frame.replaceChildren();
    const active = () => request === turn && box.open && grid.contains(item.row);
    function error() {
      if (active()) frame.textContent = text.unavailable();
    }
    if (!grid.contains(item.row)) return box.close();
    item
      .read()
      .then((src) => {
        if (!active()) return;
        if (!src) return error();
        const img = el('img');
        img.alt = item.alt;
        img.referrerPolicy = 'no-referrer';
        img.onerror = error;
        img.src = src;
        frame.replaceChildren(img);
      })
      .catch(error);
  }
  box.addEventListener('keydown', (event) => {
    if (images.length > 1 && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      show(event.key === 'ArrowLeft' ? -1 : 1);
    }
  });
  let start: PointerEvent | undefined;
  frame.onpointerdown = (event) => {
    start = event.isPrimary && event.clientX > 28 && event.clientX < innerWidth - 28 ? event : undefined;
    if (start && event.pointerType === 'mouse') frame.setPointerCapture(event.pointerId);
  };
  frame.onpointercancel = () => {
    start = undefined;
  };
  frame.onpointerup = (event) => {
    if (!start || images.length < 2 || start.pointerId !== event.pointerId) return;
    const dx = event.clientX - start.clientX;
    const dy = event.clientY - start.clientY;
    const direction = swipeDirection(dx, dy, event.timeStamp - start.timeStamp);
    start = undefined;
    if (direction) show(direction === 'next' ? 1 : -1);
  };
  box.onclick = (e) => {
    if (e.target === box) box.close();
  };
  // 絞り込みや同期で表示中のカードが一覧を離れたら、古い内容を出し続けない。
  const observer = new MutationObserver(() => {
    const { row, source } = images[at];
    if (!grid.contains(row) || (source && !row.contains(source))) box.close();
  });
  observer.observe(grid, { childList: true, subtree: true });
  box.onclose = () => {
    observer.disconnect();
    box.remove();
  };
  document.body.append(box);
  box.showModal();
  show(0);
}
