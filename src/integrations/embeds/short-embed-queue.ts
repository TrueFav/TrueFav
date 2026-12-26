import { resolveShortEmbed, type Redirect, type ShortSource } from './short-embed';

interface Viewer {
  active: () => boolean;
  finish: (url?: string) => void;
}

interface Check {
  source: ShortSource;
  redirect: Redirect;
  viewers: Set<Viewer>;
  controller: AbortController;
  started: boolean;
}

// 一覧と詳細で同じ短縮リンクが見えても、転送先の確認は一度だけ。
// 一方を閉じても、ほかに表示中のカードがあれば確認を続ける。
export function createShortQueue() {
  const checks = new Map<string, Check>();
  let running = 0;

  function forget(check: Check) {
    if (checks.get(check.source.url) === check) checks.delete(check.source.url);
  }

  async function run(check: Check) {
    const active = () => Array.from(check.viewers).some((viewer) => viewer.active());
    const url = await resolveShortEmbed(check.source, check.redirect, active, check.controller.signal).catch(
      () => undefined,
    );
    forget(check);
    for (const viewer of check.viewers) viewer.finish(viewer.active() ? url : undefined);
    running--;
    drain();
  }

  function drain() {
    for (const check of checks.values()) {
      if (running >= 2) break;
      if (check.started) continue;
      check.started = true;
      running++;
      void run(check);
    }
  }

  return function enqueue(
    source: ShortSource,
    redirect: Redirect,
    signal: AbortSignal,
    active: () => boolean,
  ) {
    return new Promise<string | undefined>((resolve) => {
      if (signal.aborted || !active()) return resolve(undefined);
      const check: Check = checks.get(source.url) ?? {
        source,
        redirect,
        viewers: new Set(),
        controller: new AbortController(),
        started: false,
      };
      const viewer: Viewer = {
        active,
        finish(url) {
          signal.removeEventListener('abort', cancel);
          check.viewers.delete(viewer);
          resolve(url);
        },
      };
      function cancel() {
        viewer.finish();
        if (!check.viewers.size) {
          forget(check);
          check.controller.abort();
        }
      }
      check.viewers.add(viewer);
      signal.addEventListener('abort', cancel, { once: true });
      checks.set(source.url, check);
      drain();
    });
  };
}
