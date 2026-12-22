import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { SyncWatch } from '../src/lib/sync-watch';

function clock(t: TestContext) {
  const events: boolean[] = [];
  let now = 0;
  let hidden = false;
  t.mock.timers.enable({ apis: ['setInterval'] });
  const watch = new SyncWatch(
    (delayed) => events.push(delayed),
    () => now,
    () => hidden,
  );
  const step = (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      now += 3000;
      t.mock.timers.tick(3000);
    }
  };
  watch.start();
  return {
    watch,
    events,
    step,
    hide: (value: boolean) => {
      hidden = value;
    },
    sleep: () => {
      now += 600_000;
    },
  };
}

test('進捗の変化と通信の完了で待機時間をリセットし、再開時に案内を消す', (t) => {
  const { step, events, watch } = clock(t);
  step(4);
  watch.activity();
  step(4);
  assert.deepEqual(events, []);
  step(1);
  step(12);
  assert.deepEqual(events, [true]);
  watch.activity();
  assert.deepEqual(events, [true, false]);
  step(6);
  assert.deepEqual(events, [true, false, true]);
  watch.stop();
  watch.activity();
  step(12);
  assert.deepEqual(events, [true, false, true]);
});

test('バックグラウンドとスリープ時間を同期停止として扱わない', (t) => {
  const { step, events, hide, sleep, watch } = clock(t);
  step(4);
  hide(true);
  step(30);
  hide(false);
  step(4);
  sleep();
  step(5);
  assert.deepEqual(events, []);
  step(1);
  assert.deepEqual(events, [true]);
  watch.stop();
});
