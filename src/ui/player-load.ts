import type { PlayerIssue, PlayerPolicy } from '../integrations/embeds/contract';

interface PlayerRequest {
  signal: AbortSignal;
  manual: boolean;
  active(): boolean;
  visible?(): boolean;
  attach(): void;
  playback?(playing: boolean): void;
  failed(message: string): void;
  paused?(message: string): void;
  warning?(message?: string): void;
}

// iframe はDOMに追加した時点で通信を始める。待機中に許可が変わった場合も直前に照合する。
export async function mountPlayer(policy: PlayerPolicy, frame: HTMLIFrameElement, request: PlayerRequest) {
  const { signal } = request;
  const host = frame.ownerDocument.defaultView;
  if (!host || signal.aborted || !request.active()) return;
  const turn = await policy.queue.acquire(signal, request.manual, host);
  if (!turn) return;
  if (turn === 'paused') {
    if (!signal.aborted && request.active()) (request.paused ?? request.failed)(policy.text('paused'));
    return;
  }
  if (signal.aborted || !request.active()) return turn.release();
  const { release } = turn;
  const answered = turn.trackResponse();

  const events = new AbortController();
  const options = { signal: events.signal };
  let loaded = false;
  let warned = false;
  let playing = false;
  function playback(active: boolean) {
    if (playing === active) return;
    playing = active;
    request.playback?.(active);
  }
  // load だけでは再生可否は分からない。一方、公式の通知なしで操作できる枠もある。
  const timeout = setTimeout(() => {
    if (!loaded) return fail('timeout');
    answered();
    release();
    warned = true;
    request.warning?.(policy.text('unconfirmed'));
  }, policy.timeoutMs);
  let settling: ReturnType<typeof setTimeout> | undefined;
  function stop() {
    signal.removeEventListener('abort', stop);
    events.abort();
    clearTimeout(timeout);
    clearTimeout(settling);
  }
  signal.addEventListener('abort', stop, { once: true });

  function fail(issue: PlayerIssue | 'timeout') {
    if (signal.aborted || events.signal.aborted) return;
    stop();
    const paused =
      policy.affectsService(issue) &&
      !frame.ownerDocument.hidden &&
      (request.visible?.() ?? request.active()) &&
      policy.queue.failure();
    answered();
    release();
    const text = policy.text(issue);
    request.failed(paused ? text + ' ' + policy.text('paused') : text);
  }

  // 枠の初期化が終わっても、後から投稿取得エラーが届くことがある。
  // 次の枠に順番を譲っても、再生が始まるまでは連続失敗の記録を消さない。
  function yieldAfterLoad() {
    settling ??= setTimeout(release, policy.settleMs);
  }
  host.addEventListener(
    'message',
    (event) => {
      const state = policy.event(event, frame.contentWindow);
      if (!state) return;
      if (state === 'inactive') return playback(false);
      clearTimeout(timeout);
      if (state !== 'ready' && state !== 'playing') return fail(state);
      if (warned) {
        warned = false;
        request.warning?.();
      }
      answered();
      if (state === 'ready') return yieldAfterLoad();
      playback(true);
      policy.queue.success();
      release();
    },
    options,
  );
  frame.addEventListener(
    'load',
    () => {
      // 同じ枠の遷移前に届いた再生通知を、新しいページへ持ち越さない。
      if (loaded) return playback(false);
      loaded = true;
      yieldAfterLoad();
    },
    options,
  );
  frame.addEventListener('error', () => fail('network'), options);
  try {
    request.attach();
  } catch {
    fail('unknown');
  }
}
