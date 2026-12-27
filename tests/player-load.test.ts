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
  async function load() {
    const controller = new AbortController();
    const frame = Object.assign(new EventTarget(), {
      ownerDocument: { defaultView: host },
      contentWindow: {},
    });
    await mountPlayer(policy, frame as unknown as HTMLIFrameElement, {
      signal: controller.signal,
      manual: false,
      active: () => true,
      attach: () => frame.dispatchEvent(new Event('load')),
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
    return { notify, abort: () => controller.abort() };
  }
  return { policy, results, load };
}

test('枠だけ読み込まれたら無応答を案内する。閉じた枠と準備済みの枠は対象外', async (t) => {
  const { policy, results, load } = setup(t);
  (await load()).abort();
  const blank = await load();
  t.mock.timers.tick(policy.settleMs);
  const working = await load();
  working.notify('onPlayerReady');
  t.mock.timers.tick(policy.timeoutMs);
  blank.notify('onPlayerError', { errorCode: 2005 });
  assert.deepEqual(results, [policy.text('timeout')]);
  working.abort();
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
