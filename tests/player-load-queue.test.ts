import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { createPlayerQueue } from '../src/lib/player-load-queue';

const limits = { idleMs: 300, failureLimit: 2, pauseMs: 60_000 };

function setup(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const queue = createPlayerQueue(limits);
  const scroll = new EventTarget();
  const started: string[] = [];

  function request(name: string, manual = false) {
    const controller = new AbortController();
    const result = queue.acquire(controller.signal, manual, scroll);
    void result.then((turn) => {
      if (turn && turn !== 'paused') started.push(name);
    });
    return {
      result,
      abort: () => controller.abort(),
      async release() {
        const turn = await result;
        assert.ok(turn && turn !== 'paused');
        turn.release();
      },
    };
  }

  async function tick(ms: number) {
    t.mock.timers.tick(ms);
    // 時刻を進めた直後に解決した acquire の結果も含める。
    await Promise.resolve();
    return [...started];
  }

  return { queue, request, tick, move: () => scroll.dispatchEvent(new Event('scroll')) };
}

test('初期化は1件ずつ進め、手動操作を待機中の自動読み込みより優先する', async (t) => {
  const { request, tick } = setup(t);
  const first = request('A');
  const second = request('B');
  assert.deepEqual(await tick(limits.idleMs), ['A']);
  const manual = request('手動', true);
  assert.deepEqual(await tick(1000), ['A']);
  await first.release();
  assert.deepEqual(await tick(0), ['A', '手動']);
  // 古い枠の解放と中断が重なっても、次の枠を飛ばさない。
  first.abort();
  await first.release();
  assert.deepEqual(await tick(1000), ['A', '手動']);
  manual.abort();
  assert.deepEqual(await tick(0), ['A', '手動', 'B']);
  await second.release();
});

test('最後のスクロールから待ち直し、画面外に出て中断した枠は開始しない', async (t) => {
  const { request, tick, move } = setup(t);
  const hidden = request('画面外');
  const visible = request('表示中');
  await tick(200);
  move();
  hidden.abort();
  assert.equal(await hidden.result, undefined);
  assert.deepEqual(await tick(200), []);
  move();
  const manual = request('手動', true);
  assert.deepEqual(await tick(0), ['手動']);
  await manual.release();
  assert.deepEqual(await tick(limits.idleMs - 1), ['手動']);
  assert.deepEqual(await tick(1), ['手動', '表示中']);
  await visible.release();
});

test('連続失敗時は待ち行列も停止し、手動操作と停止期間後の新規読み込みだけを許可する', async (t) => {
  const { queue, request, tick } = setup(t);
  const first = request('A');
  const second = request('B');
  const waiting = request('待機中');
  await tick(limits.idleMs);
  assert.equal(queue.failure(), false);
  await first.release();
  const manual = request('再試行', true);
  assert.equal(queue.failure(), true);
  assert.equal(await waiting.result, 'paused');
  await second.release();
  assert.deepEqual(await tick(0), ['A', 'B', '再試行']);
  await manual.release();
  await tick(limits.pauseMs - 1);
  assert.equal(await request('停止中').result, 'paused');
  assert.deepEqual(await tick(limits.pauseMs), ['A', 'B', '再試行']);

  const fresh = request('新規');
  assert.deepEqual(await tick(limits.idleMs), ['A', 'B', '再試行', '新規']);
  await fresh.release();
});

test('再生成功や十分な時間を挟んだ失敗は連続とみなさない', async (t) => {
  const { queue, tick } = setup(t);
  assert.equal(queue.failure(), false);
  queue.success();
  assert.equal(queue.failure(), false);
  await tick(limits.pauseMs);
  assert.equal(queue.failure(), false);
  assert.equal(queue.failure(), true);
});
