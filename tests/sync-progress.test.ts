import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { SyncReporter, type SyncState } from '../src/lib/sync-progress';

function recording(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  let current: SyncState | undefined = { status: 'syncing', fullCheck: 'startup' };
  const received: SyncState[] = [];
  const reporter = new SyncReporter(
    () => current,
    (state) => {
      received.push(state);
      current = state;
    },
  );
  reporter.start();
  t.after(() => reporter.stop());
  return {
    reporter,
    received,
    release: () => {
      current = undefined;
    },
  };
}

test('照合中の件数はまとめて通知し、送信に移ると未通知の照合件数を破棄する', (t) => {
  const { reporter, received } = recording(t);
  const check = (done: number) => reporter.report({ phase: 'checking', done, total: 10 });
  check(0);
  check(1);
  check(2);
  t.mock.timers.tick(249);
  assert.equal(received.length, 1);
  t.mock.timers.tick(1);
  check(3);
  reporter.report({ phase: 'sending', total: 1 });
  t.mock.timers.tick(250);
  assert.deepEqual(
    received.map((state) => state.progress),
    [
      { phase: 'checking', done: 0, total: 10 },
      { phase: 'checking', done: 2, total: 10 },
      { phase: 'sending', total: 1 },
    ],
  );
  assert.ok(received.every((state) => state.fullCheck === 'startup'));
});

test('担当交代や同期終了のあとに古いタイマーから進捗を送らない', (t) => {
  const { reporter, received, release } = recording(t);
  const receive = (received: number) => reporter.report({ phase: 'receiving', received });
  receive(1);
  receive(2);
  reporter.stop();
  t.mock.timers.tick(250);
  reporter.start();
  receive(3);
  release();
  t.mock.timers.tick(250);
  reporter.report({ phase: 'finishing' });
  assert.deepEqual(
    received.map((state) => state.progress),
    [{ phase: 'receiving', received: 1 }],
  );
});
