type Turn = { release(): void; trackResponse(): () => void };
export type PlayerTurn = Turn | 'paused' | undefined;
type Entry = {
  manual: boolean;
  kind: 'player' | 'lookup';
  after: number;
  start: (state: 'granted' | 'paused' | undefined) => void;
};

export interface LoadLimits {
  idleMs: number;
  failureLimit: number;
  pauseMs: number;
  maxPending?: number;
}

// 同じサービスの初期化だけを直列化する。読み込み済みのプレーヤーの再生は妨げない。
// URL、カード、失敗履歴は保存せず、この画面のメモリだけを使う。
export function createPlayerQueue(limits: LoadLimits) {
  const pending = new Set<Entry>();
  const maxPending = limits.maxPending ?? Infinity;
  const responses = new Set<() => void>();
  const onResume = new Set<() => void>();
  let busy = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let resumeTimer: ReturnType<typeof setTimeout> | undefined;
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
    // 未応答の枠が多いときも、手動操作と短縮リンクの照会には順番を渡す。
    const entries = [...pending];
    const next =
      entries.find((entry) => entry.manual) ??
      entries.find((entry) => entry.kind === 'lookup' || responses.size < maxPending);
    if (!next) return;
    if (next.after > now) {
      timer = setTimeout(pump, next.after - now);
      return;
    }
    next.start('granted');
  }

  function grant(signal: AbortSignal): Turn {
    busy = true;
    let released = false;
    function release() {
      if (released) return;
      released = true;
      signal.removeEventListener('abort', release);
      busy = false;
      pump();
    }
    signal.addEventListener('abort', release, { once: true });

    // 次の枠に順番を譲った後も、応答・時間切れ・中止のいずれかまで数える。
    function answered() {
      if (!responses.delete(answered)) return;
      signal.removeEventListener('abort', answered);
      pump();
    }
    function trackResponse() {
      if (!released) {
        responses.add(answered);
        signal.addEventListener('abort', answered, { once: true });
      }
      return answered;
    }
    return { release, trackResponse };
  }

  function acquire(
    signal: AbortSignal,
    manual: boolean,
    scroll: EventTarget,
    kind: Entry['kind'] = 'player',
  ) {
    return new Promise<PlayerTurn>((resolve) => {
      if (signal.aborted) return resolve(undefined);
      const entry: Entry = {
        manual,
        kind,
        after: manual ? 0 : Date.now() + limits.idleMs,
        start(state) {
          pending.delete(entry);
          if (!manual) scroll.removeEventListener('scroll', defer, true);
          signal.removeEventListener('abort', cancel);
          resolve(state === 'granted' ? grant(signal) : state);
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

  function resumeWaiting() {
    clearTimeout(resumeTimer);
    if (!onResume.size) return;
    // 別の枠のエラーで休止期間が延びた場合は、最新の期限まで待つ。
    const remaining = pausedUntil - Date.now();
    if (remaining > 0) {
      resumeTimer = setTimeout(resumeWaiting, remaining);
      return;
    }
    for (const notify of onResume) notify();
    onResume.clear();
  }

  // 休止で見送ったカードだけが登録し、再開時に表示範囲や許可を照合し直す。
  function whenResumed(signal: AbortSignal, callback: () => void) {
    if (signal.aborted) return;
    function cancel() {
      onResume.delete(notify);
      if (!onResume.size) clearTimeout(resumeTimer);
    }
    function notify() {
      signal.removeEventListener('abort', cancel);
      queueMicrotask(() => {
        if (!signal.aborted) callback();
      });
    }
    onResume.add(notify);
    signal.addEventListener('abort', cancel, { once: true });
    // 背景タブでタイマーが遅れていても、期限後の登録は待たせない。
    if (onResume.size === 1 || pausedUntil <= Date.now()) resumeWaiting();
  }

  function failure() {
    const now = Date.now();
    if (now - lastFailure >= limits.pauseMs) failures = 0;
    lastFailure = now;
    if (++failures < limits.failureLimit) return false;
    pausedUntil = now + limits.pauseMs;
    pump();
    return true;
  }

  return {
    acquire,
    whenResumed,
    failure,
    success() {
      failures = 0;
      pausedUntil = 0;
      resumeWaiting();
    },
  };
}
