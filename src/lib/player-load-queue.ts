type Turn = { release(): void };
export type PlayerTurn = Turn | 'paused' | undefined;
type Entry = { manual: boolean; after: number; start: (turn: PlayerTurn) => void };

export interface LoadLimits {
  idleMs: number;
  failureLimit: number;
  pauseMs: number;
}

// 同じサービスの初期化だけを直列化する。読み込み済みのプレーヤーの再生は妨げない。
// URL、カード、失敗履歴は保存せず、この画面のメモリだけを使う。
export function createPlayerQueue(limits: LoadLimits) {
  const pending = new Set<Entry>();
  let busy = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastFailure = 0;
  let failures = 0;
  let pausedUntil = 0;

  function pump() {
    clearTimeout(timer);
    const now = Date.now();
    if (now < pausedUntil) {
      for (const entry of pending) {
        if (!entry.manual) entry.start('paused');
      }
    }
    if (busy || !pending.size) return;
    const next = [...pending].find((entry) => entry.manual) ?? pending.values().next().value!;
    if (next.after > now) {
      timer = setTimeout(pump, next.after - now);
      return;
    }
    busy = true;
    let released = false;
    next.start({
      release() {
        if (released) return;
        released = true;
        busy = false;
        pump();
      },
    });
  }

  function acquire(signal: AbortSignal, manual: boolean, scroll: EventTarget) {
    return new Promise<PlayerTurn>((resolve) => {
      if (signal.aborted) return resolve(undefined);
      const entry: Entry = {
        manual,
        after: manual ? 0 : Date.now() + limits.idleMs,
        start(turn) {
          pending.delete(entry);
          if (!manual) scroll.removeEventListener('scroll', defer, true);
          signal.removeEventListener('abort', cancel);
          if (turn && turn !== 'paused') {
            const release = turn.release;
            signal.addEventListener('abort', release, { once: true });
            resolve({
              release() {
                signal.removeEventListener('abort', release);
                release();
              },
            });
          } else resolve(turn);
        },
      };
      function defer() {
        entry.after = Date.now() + limits.idleMs;
      }
      function cancel() {
        entry.start(undefined);
        pump();
      }
      pending.add(entry);
      signal.addEventListener('abort', cancel, { once: true });
      if (!manual) scroll.addEventListener('scroll', defer, { capture: true, passive: true });
      pump();
    });
  }

  function failure() {
    const now = Date.now();
    if (now - lastFailure >= limits.pauseMs) failures = 0;
    lastFailure = now;
    if (++failures < limits.failureLimit) return false;
    pausedUntil = now + limits.pauseMs;
    // 再開タイマーで失敗した投稿を一斉に読み直さない。
    pump();
    return true;
  }

  return {
    acquire,
    failure,
    success() {
      failures = 0;
    },
  };
}
