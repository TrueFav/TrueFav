import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { tiktokPlayback } from '../src/integrations/tiktok/playback';
import { createPlayerQueue } from '../src/lib/player-load-queue';
import { mountPlayer } from '../src/ui/player-load';

function setup(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const policy = {
    ...tiktokPlayback,
    queue: createPlayerQueue({ idleMs: 0, failureLimit: 2, pauseMs: 60_000 }),
  };
  const host = new EventTarget();
  const results: string[] = [];
  const warnings: (string | undefined)[] = [];
  const playback: boolean[] = [];
  async function load({ loaded = true, visible = true } = {}) {
    const controller = new AbortController();
    const frame = Object.assign(new EventTarget(), {
      ownerDocument: { defaultView: host },
      contentWindow: {},
    });
    await mountPlayer(policy, frame as unknown as HTMLIFrameElement, {
      signal: controller.signal,
      manual: false,
      active: () => true,
      visible: () => visible,
      attach: () => {
        if (loaded) frame.dispatchEvent(new Event('load'));
      },
      warning: (message) => warnings.push(message),
      playback: (active) => playback.push(active),
      failed: (message) => results.push(message),
    });
    function notify(type: string, value?: unknown) {
      const event = Object.assign(new Event('message'), {
        origin: 'https://www.tiktok.com',
        source: frame.contentWindow,
        data: { 'x-tiktok-player': true, type, value },
      });
      host.dispatchEvent(event);
    }
    return { notify, abort: () => controller.abort(), reload: () => frame.dispatchEvent(new Event('load')) };
  }
  return { policy, results, warnings, playback, load };
}

test('状態変化のたびに保持を切り替え、重複通知・別ページや破棄後の状態を残さない', async (t) => {
  const { results, playback, load } = setup(t);
  const frame = await load();
  for (const value of [-1, 0, 1, 1, 2, 2, 1, 0, 1]) frame.notify('onStateChange', value);
  frame.reload();
  frame.abort();
  frame.notify('onStateChange', 1);
  assert.deepEqual(playback, [true, false, true, false, true, false]);
  assert.deepEqual(results, []);
});

test('読み込み済みの枠は時間切れでも消さず、遅れて届いた準備完了で案内を外す', async (t) => {
  const { policy, results, warnings, load } = setup(t);
  (await load()).abort();
  const blank = await load();
  t.mock.timers.tick(policy.settleMs);
  const working = await load();
  working.notify('onPlayerReady');
  t.mock.timers.tick(policy.timeoutMs);
  assert.deepEqual(results, []);
  assert.deepEqual(warnings, [policy.text('unconfirmed')]);
  blank.notify('onPlayerReady');
  assert.deepEqual(warnings, [policy.text('unconfirmed'), undefined]);
  blank.notify('onPlayerError', { errorCode: 2005 });
  assert.deepEqual(results, [policy.text('network')]);
  working.abort();
});

test('枠の読み込み自体が時間切れなら失敗として扱い、未応答の順番を解放する', async (t) => {
  const { policy, results, warnings, load } = setup(t);
  for (let i = 0; i < 2; i++) {
    await load({ loaded: false });
    t.mock.timers.tick(policy.timeoutMs);
  }
  await load();
  const timeout = policy.text('timeout');
  const paused = policy.text('paused');
  assert.deepEqual(results, [timeout, timeout + ' ' + paused, paused]);
  assert.deepEqual(warnings, []);
});

test('投稿固有の失敗と画面外の通信エラーは続いても他の投稿を止めない', async (t) => {
  const { policy, results, load } = setup(t);
  for (const code of [1001, 1001, 3001, 3001, 1234, 2005, 2005]) {
    const frame = await load({ visible: code !== 2005 });
    frame.notify('onPlayerError', { errorCode: code });
  }
  const next = await load();
  next.notify('onStateChange', 1);
  const expected = ['invalid', 'invalid', 'playback', 'playback', 'unknown', 'network', 'network'] as const;
  assert.deepEqual(results, expected.map(policy.text));
  next.abort();
});

test('準備完了から遅れて届くエラーも2件続けば休止し、同じ通知は二重に数えない', async (t) => {
  const { policy, results, load } = setup(t);
  for (let i = 0; i < 2; i++) {
    const frame = await load();
    frame.notify('onPlayerReady');
    t.mock.timers.tick(policy.settleMs + 100);
    for (let n = 0; n < 2; n++) frame.notify('onPlayerError', { errorCode: 2005 });
  }
  await load();
  const network = policy.text('network');
  const paused = policy.text('paused');
  assert.deepEqual(results, [network, network + ' ' + paused, paused]);
});
