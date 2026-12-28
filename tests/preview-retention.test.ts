import assert from 'node:assert/strict';
import test from 'node:test';
import { createPreviewRetention } from '../src/lib/preview-retention';

test('30枠を通過しても直近6枠だけを待機させ、時間切れで一度ずつ解放する', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const keep = createPreviewRetention(6, 30_000);
  const released: number[] = [];
  const ids = Array.from({ length: 30 }, (_, i) => i);
  for (const id of ids)
    keep(
      () => released.push(id),
      () => false,
    );
  t.mock.timers.tick(0);
  assert.deepEqual(released, ids.slice(0, -6));
  t.mock.timers.tick(30_000);
  assert.deepEqual(released, ids);
});

test('画面に戻った枠と既に破棄した枠を待機件数に含めず、古いタイマーも残さない', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const keep = createPreviewRetention(2, 30_000);
  const released: number[] = [];
  const leave = (id: number) =>
    keep(
      () => released.push(id),
      () => false,
    );
  const returned = leave(1);
  leave(2);
  const removed = leave(3);
  returned();
  t.mock.timers.tick(0);
  removed();
  t.mock.timers.tick(20_000);
  leave(1);
  assert.equal(released.length, 0);
  t.mock.timers.tick(10_000);
  assert.deepEqual(released, [2]);
  t.mock.timers.tick(20_000);
  assert.deepEqual(released, [2, 1]);
});

test('操作中の枠と遅れて再生が始まった枠は、件数による早期解放をしない', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const keep = createPreviewRetention(1, 30_000);
  const released: number[] = [];
  let playing = false;
  keep(
    () => released.push(1),
    () => true,
  );
  keep(
    () => released.push(2),
    () => playing,
  );
  playing = true;
  keep(
    () => released.push(3),
    () => false,
  );
  t.mock.timers.tick(0);
  assert.equal(released.length, 0);
  keep(
    () => released.push(4),
    () => false,
  );
  t.mock.timers.tick(0);
  assert.deepEqual(released, [3]);
  t.mock.timers.tick(30_000);
  assert.deepEqual(released, [3, 1, 2, 4]);
});
