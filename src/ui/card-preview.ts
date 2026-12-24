import { artworkCovers, type ArtworkPreview } from '../integrations/artwork';
import type { Favorite } from '../lib/types';
import { safeUrl } from '../lib/validation';
import { el } from './elements';
import { thumbnailFailure, thumbnailLoader } from './thumbnail-load';

interface CoverSlot {
  key: string;
  frame: HTMLElement;
  action: { choose: () => HTMLElement };
  help?: HTMLElement;
  session: Set<string>;
}
const slots = new WeakMap<Element, CoverSlot>();

export function rememberCover(slot: CoverSlot) {
  slot.frame.dataset.retainCover = '';
  slots.set(slot.frame, slot);
}

// 同じ一覧を同期的に描き直す間だけ表紙を退避する。終了時に一覧から消えた照会を中止する。
export function retainCovers(grid: HTMLElement) {
  const frames = new Map<string, CoverSlot>();
  const unused = el('div');
  for (const node of grid.querySelectorAll('[data-retain-cover]')) {
    const slot = slots.get(node);
    if (!slot) continue;
    frames.set(slot.key, slot);
    unused.append(node);
  }
  return { frames, release: () => artworkCovers?.release(unused) };
}
export type RetainedCovers = ReturnType<typeof retainCovers>;

export type PreviewLink = ReturnType<typeof createPreviewLink>;

// 再発見の画像は詳細を開くボタンに入れる。リンクや再試行ボタンを入れ子にしない。
export function createPreviewLink(mode: 'link' | 'image' = 'link') {
  // 一覧の再描画ですぐに同じ失敗を繰り返さない。タブを閉じると記録も消える。
  const failedPreviews = new Set<string>();

  return function previewLink(
    post: Favorite,
    title: string,
    className: string,
    urls: string[],
    choose?: () => HTMLElement,
    extra?: ArtworkPreview,
  ) {
    const frame = mode === 'link' ? el('a', className) : el('span', className);
    if (frame instanceof HTMLAnchorElement) {
      frame.href = safeUrl(post.url);
      frame.target = '_blank';
      frame.rel = 'noopener noreferrer';
    }

    const img = el('img');
    img.alt = title;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    frame.append(img);
    if (!extra) {
      const start = thumbnailLoader(post, urls, img, (retry) => {
        if (mode === 'image') return frame.remove();
        const help = thumbnailFailure(() => {
          help.replaceWith(frame);
          retry();
        });
        if (choose) help.append(choose());
        frame.replaceWith(help);
      });
      requestAnimationFrame(() => void start());
      return frame;
    }

    let hasHelp = false;
    let fullCover: string | undefined;
    const failuresFor = (src: string) =>
      src === fullCover && extra?.failedImages ? extra.failedImages : failedPreviews;
    let recovered = false;
    function showCover(image?: string) {
      fullCover = image;
      if (image) urls.unshift(image);
      showNext();
    }
    function tryRecovery(src: string) {
      if (!frame.isConnected) return true;
      if (src !== fullCover || recovered || !extra?.recover) return false;
      recovered = true;
      extra.recover(frame, showCover);
      return true;
    }
    function showNext() {
      if (!frame.isConnected) return;
      // 各候補はこのカードで一度だけ試す。通信に時間がかかっても前の候補には戻らない。
      let src = urls.shift();
      while (src && failuresFor(src).has(src)) {
        if (tryRecovery(src)) return;
        src = urls.shift();
      }
      if (mode === 'link' && extra && !hasHelp) {
        const help = extra.fallback(src);
        if (help) {
          const slot = slots.get(frame);
          if (slot) {
            help.dataset.retainCover = '';
            slot.help = help;
          }
          frame.after(help);
          hasHelp = true;
        }
      }
      if (!src) {
        if (choose && !hasHelp) frame.replaceWith(choose());
        else {
          // 通常の候補も失敗した場合は、再試行用の案内だけを引き継ぐ。
          const slot = slots.get(frame);
          if (slot?.help) slots.set(slot.help, slot);
          frame.remove();
        }
        return;
      }

      img.onerror = () => {
        if (!frame.isConnected) return;
        const failed = failuresFor(src);
        failed.add(src);
        setTimeout(() => failed.delete(src), 15_000);
        if (!tryRecovery(src)) showNext();
      };
      img.classList.toggle('artwork-full', src === fullCover);
      img.src = src;
    }
    requestAnimationFrame(() => {
      if (!frame.isConnected) return;
      extra.resolve(frame, showCover);
    });
    return frame;
  };
}
