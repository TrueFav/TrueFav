import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { createPlayerQueue } from '../src/lib/player-load-queue';

const limits = { idleMs: 300, failureLimit: 2, pauseMs: 60_000 };

function setup(t: TestContext, maxPending?: number) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const queue = createPlayerQueue({ ...limits, maxPending });
  const scroll = new EventTarget();
  const started: string[] = [];

  function request(name: string, manual = false, kind: 'player' | 'lookup' = 'player') {
    const controller = new AbortController();
    const result = queue.acquire(controller.signal, manual, scroll, kind);
    void result.then((turn) => {
      if (turn && turn !== 'paused') started.push(name);
    });
    return {
      result,
      abort: () => controller.abort(),
      async track() {
        const turn = await result;
        assert.ok(turn && turn !== 'paused');
        return turn.trackResponse();
      },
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

test('順番を譲っても未応答は上限まで。応答と中止の二重解放で次の枠を始めない', async (t) => {
  const { request, tick } = setup(t, 2);
  const first = request('A');
  const second = request('B');
  const third = request('C');
  const fourth = request('D');
  await tick(limits.idleMs);
  const answer = await first.track();
  await first.release();
  const lateAnswer = await second.track();
  await second.release();
  assert.deepEqual(await tick(10_000), ['A', 'B']);

  answer();
  assert.deepEqual(await tick(0), ['A', 'B', 'C']);
  const finish = await third.track();
  await third.release();
  answer();
  first.abort();
  assert.deepEqual(await tick(0), ['A', 'B', 'C']);
  second.abort();
  assert.deepEqual(await tick(0), ['A', 'B', 'C', 'D']);
  lateAnswer();
  finish();
  await fourth.release();
});

test('未応答の上限に達しても手動操作と短縮URLの照会は順に開始する', async (t) => {
  const { request, tick } = setup(t, 1);
  const first = request('A');
  const next = request('B');
  const lookup = request('短縮URL', false, 'lookup');
  await tick(limits.idleMs);
  const answer = await first.track();
  const manual = request('手動', true);
  await first.release();
  assert.deepEqual(await tick(0), ['A', '手動']);
  await manual.release();
  assert.deepEqual(await tick(0), ['A', '手動', '短縮URL']);
  await lookup.release();
  assert.deepEqual(await tick(500), ['A', '手動', '短縮URL']);
  answer();
  assert.deepEqual(await tick(0), ['A', '手動', '短縮URL', 'B']);
  await next.release();
});

test('休止期限が延びたら待ち直し、中止されていないカードだけに一度再開を通知する', async (t) => {
  const { queue, tick } = setup(t);
  queue.failure();
  queue.failure();
  const live = new AbortController();
  const closed = new AbortController();
  const events: string[] = [];
  queue.whenResumed(live.signal, () => events.push('表示中'));
  queue.whenResumed(closed.signal, () => events.push('中止'));
  await tick(100);
  closed.abort();
  queue.failure();
  await tick(limits.pauseMs - 1);
  assert.deepEqual(events, []);
  await tick(1);
  assert.deepEqual(events, ['表示中']);
  queue.success();
  await tick(limits.pauseMs);
  assert.deepEqual(events, ['表示中']);
});

test('手動の再生成功で早期再開し、登録と通知の間に閉じたカードを除外する', async (t) => {
  const { queue, request, tick } = setup(t);
  queue.failure();
  queue.failure();
  const live = new AbortController();
  const closed = new AbortController();
  const events: string[] = [];
  queue.whenResumed(live.signal, () => events.push('休止中に登録'));
  queue.whenResumed(closed.signal, () => events.push('直後に閉じた'));
  queue.success();
  queue.whenResumed(live.signal, () => events.push('復帰後に登録'));
  closed.abort();
  assert.deepEqual(events, []);
  await tick(0);
  assert.deepEqual(events, ['休止中に登録', '復帰後に登録']);
  const fresh = request('自動再開');
  assert.deepEqual(await tick(limits.idleMs), ['自動再開']);
  await fresh.release();
  await tick(limits.pauseMs);
  assert.equal(events.length, 2);
});

test('背景タブで期限を過ぎ、タイマーより先に登録した場合も一度だけ再開する', async (t) => {
  const { queue, tick } = setup(t);
  queue.failure();
  queue.failure();
  const { signal } = new AbortController();
  const events: string[] = [];
  queue.whenResumed(signal, () => events.push('A'));
  t.mock.timers.setTime(Date.now() + limits.pauseMs + 1);
  queue.whenResumed(signal, () => events.push('B'));
  assert.deepEqual(events, []);
  await Promise.resolve();
  assert.deepEqual(events, ['A', 'B']);
  await tick(limits.pauseMs);
  assert.deepEqual(events, ['A', 'B']);
});
