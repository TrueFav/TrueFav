import { resolveShortEmbed, type Redirect, type ShortSource } from './short-embed';

type Acquire = (signal: AbortSignal) => Promise<{ release(): void } | 'paused' | undefined>;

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
export function createShortQueue(acquire?: Acquire, reuseMs = 0) {
  const checks = new Map<string, Check>();
  const recent = new Map<string, { url: string; expires: number; timer: ReturnType<typeof setTimeout> }>();
  let running = 0;

  // 検証済みの転送先だけを短時間共有する。参照しても期限は延ばさない。
  function remember(key: string, url: string) {
    const expires = Date.now() + reuseMs;
    const timer = setTimeout(() => recent.delete(key), reuseMs);
    recent.set(key, { url, expires, timer });
  }

  function clear() {
    for (const { timer } of recent.values()) clearTimeout(timer);
    recent.clear();
    for (const check of checks.values()) {
      check.controller.abort();
      for (const viewer of check.viewers) viewer.finish();
    }
    checks.clear();
  }

  function forget(check: Check) {
    if (checks.get(check.source.url) === check) checks.delete(check.source.url);
  }

  async function lookup(check: Check) {
    const { signal } = check.controller;
    // 同一URLの待ち手をまとめてから順番を取る。照会中に全員が閉じたら枠も譲る。
    const turn = acquire ? await acquire(signal) : undefined;
    if (turn === 'paused') return 'paused';
    try {
      const active = () => Array.from(check.viewers).some((viewer) => viewer.active());
      return await resolveShortEmbed(check.source, check.redirect, active, signal);
    } finally {
      turn?.release();
    }
  }

  async function run(check: Check) {
    const url = await lookup(check).catch(() => undefined);
    forget(check);
    if (reuseMs > 0 && url && url !== 'paused' && Array.from(check.viewers).some((v) => v.active()))
      remember(check.source.url, url);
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

  function enqueue(source: ShortSource, redirect: Redirect, signal: AbortSignal, active: () => boolean) {
    return new Promise<string | undefined>((resolve) => {
      if (signal.aborted || !active()) return resolve(undefined);
      const cached = recent.get(source.url);
      if (cached) {
        // タイマーがバックグラウンドで遅れても期限を守る。
        if (cached.expires > Date.now()) return resolve(cached.url);
        clearTimeout(cached.timer);
        recent.delete(source.url);
      }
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
  }
  return Object.assign(enqueue, { clear });
}
