import { imageSrc, type Attachments } from '../lib/attachments';

interface Cover {
  display(files: Attachments): void;
  clear(): void;
  unavailable(): void;
}

// 読み込み中に画面外へ移動した表紙は、結果が返ってきても表示しない。
const previews = new WeakMap<Element, (near: boolean) => void>();
let observer: IntersectionObserver | undefined;

export function releaseAttachmentCover(target: Element) {
  observer?.unobserve(target);
  previews.get(target)?.(false);
  previews.delete(target);
}

export function watchAttachmentCover(target: HTMLElement, load: () => Promise<Attachments>, cover?: Cover) {
  let near = false;
  let pending: Promise<Attachments> | undefined;

  // 表紙と閲覧画面が同時に要求しても一度だけ読む。表示後は全画像を保持しない。
  function read() {
    pending ??= load().finally(() => {
      pending = undefined;
    });
    return pending;
  }

  function active() {
    return target.isConnected && previews.get(target) === update;
  }

  function update(visible: boolean) {
    if (near === visible || !cover) return;
    near = visible;
    if (!near) return cover.clear();
    void read()
      .then((files) => {
        if (near && active()) cover.display(files);
      })
      .catch(() => {
        if (near && active()) cover.unavailable();
      });
  }

  previews.set(target, update);
  if (cover) {
    if (typeof IntersectionObserver === 'undefined') {
      queueMicrotask(() => active() && update(true));
    } else {
      observer ??= new IntersectionObserver(
        (entries) => {
          for (const entry of entries) previews.get(entry.target)?.(entry.isIntersecting);
        },
        { rootMargin: '400px 0px' },
      );
      observer.observe(target);
    }
  }
  return { read, active, near: () => near };
}

// モバイル一覧は表紙の画像自体が監視対象。配置を残したまま画像データだけを外す。
export function watchAttachmentImage(image: HTMLImageElement, load: () => Promise<Attachments>) {
  function unavailable() {
    releaseAttachmentCover(image);
    image.remove();
  }
  image.onerror = () => {
    if (image.hasAttribute('src')) unavailable();
  };
  watchAttachmentCover(image, load, {
    display(files) {
      if (!image.hasAttribute('src')) image.src = imageSrc(files.images[files.cover ?? 0]);
    },
    clear: () => image.removeAttribute('src'),
    unavailable,
  });
}
