import type { PlayerIssue, PlayerPolicy } from '../integrations/embeds/contract';

interface PlayerRequest {
  signal: AbortSignal;
  manual: boolean;
  active(): boolean;
  attach(): void;
  failed(message: string): void;
}

// iframe はDOMに追加した時点で通信を始める。待機中に許可が変わった場合も直前に照合する。
export async function mountPlayer(policy: PlayerPolicy, frame: HTMLIFrameElement, request: PlayerRequest) {
  const { signal } = request;
  const host = frame.ownerDocument.defaultView;
  if (!host || signal.aborted || !request.active()) return;
  const turn = await policy.queue.acquire(signal, request.manual, host);
  if (!turn) return;
  if (turn === 'paused') {
    if (!signal.aborted && request.active()) request.failed(policy.text('paused'));
    return;
  }
  if (signal.aborted || !request.active()) return turn.release();
  const { release } = turn;

  const events = new AbortController();
  const options = { signal: events.signal };
  // エラーページでも iframe の load が届く。公式プレーヤーの応答を別に待つ。
  const timeout = setTimeout(() => fail('timeout'), policy.timeoutMs);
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
    const paused = policy.queue.failure();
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
      clearTimeout(timeout);
      if (state === 'ready') return yieldAfterLoad();
      if (state === 'playing') {
        policy.queue.success();
        release();
      } else fail(state);
    },
    options,
  );
  frame.addEventListener('load', yieldAfterLoad, { ...options, once: true });
  frame.addEventListener('error', () => fail('network'), options);
  try {
    request.attach();
  } catch {
    fail('unknown');
  }
}
