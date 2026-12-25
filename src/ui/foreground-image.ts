const watching = new Set<(top?: Element) => void>();
let observer: MutationObserver | undefined;
export function refreshForegroundImages() {
  const dialogs = document.querySelectorAll('dialog[open]');
  const top = dialogs[dialogs.length - 1];
  for (const check of watching) check(top);
}

// 設定や詳細に覆われた一覧を除き、照会の開始と中止を各プラグインに伝える。
export function watchForegroundImage(
  image: HTMLImageElement,
  enabled: () => boolean,
  done: (url?: string) => void,
  start: (deliver: (url?: string) => void) => () => void,
) {
  let stop: (() => void) | undefined;
  function remove() {
    watching.delete(check);
    if (watching.size) return;
    observer?.disconnect();
    observer = undefined;
    document.removeEventListener('visibilitychange', refreshForegroundImages);
  }
  function dispose() {
    remove();
    stop?.();
    stop = undefined;
  }
  function check(top?: Element) {
    if (!image.isConnected || !enabled()) return dispose();
    if (document.hidden || document.body.hidden || (top && !top.contains(image))) {
      stop?.();
      stop = undefined;
      return;
    }
    stop ??= start((url) => {
      remove();
      if (image.isConnected && enabled()) done(url);
    });
  }
  if (!observer) {
    observer = new MutationObserver(refreshForegroundImages);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open'],
    });
    document.addEventListener('visibilitychange', refreshForegroundImages);
  }
  watching.add(check);
  queueMicrotask(refreshForegroundImages);
  return dispose;
}
