import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import 'fake-indexeddb/auto';
import { officialServer } from '../src/lib/mcp-publisher';
import {
  remoteNotificationConnection,
  remotePendingFingerprints,
  type RemotePublisher,
} from '../src/lib/mcp-remote';
import { getMeta, setMeta } from '../src/lib/repository';

const key = 'truefav-mcp-remote';
const customerNote = () => ({
  requestId: crypto.randomUUID(),
  createdAt: new Date().toISOString(),
  op: 'note',
  memo: '非公開の検証用メモ',
});
const reply = (...rows: unknown[]) => ({ status: 200, body: JSON.stringify({ rows }) });

async function fixture(t: TestContext) {
  const previous = await getMeta(key);
  const net = t.mock.method(globalThis, 'fetch', () => {
    throw new Error('Unexpected network request');
  });
  t.after(async () => {
    await setMeta(key, previous);
    assert.equal(net.mock.callCount(), 0);
  });
  const entry: RemotePublisher = {
    origin: officialServer,
    token: 't'.repeat(43),
    state: {
      tag: '旅先',
      memos: true,
      files: false,
      updatedAt: Date.now(),
      digest: 'test',
      paused: false,
      problem: false,
      unverified: false,
    },
    inbox: { key: crypto.randomUUID(), allowed: ['note'], automatic: false, done: [] },
  };
  await setMeta(key, entry);
  const connection = await remoteNotificationConnection();
  assert.ok(connection);
  assert.match(connection, /^[a-f0-9]{64}$/);
  return { entry, connection };
}

test('AI通知は有効な公式の依頼受付だけを対象とし、以前の接続許可を引き継がない', async (t) => {
  const { entry, connection } = await fixture(t);
  const read = t.mock.fn(async () => reply());
  for (const inactive of [
    undefined,
    { ...entry, origin: 'https://external.example' },
    { ...entry, settingChange: true },
    { ...entry, token: '' },
    { ...entry, inbox: { ...entry.inbox, allowed: [] } },
    ...[{ paused: true }, { problem: true }, { unverified: true }, { updatedAt: 1 }].map((patch) => ({
      ...entry,
      state: { ...entry.state, ...patch },
    })),
  ]) {
    await setMeta(key, inactive);
    assert.equal(await remoteNotificationConnection(), undefined);
    await assert.rejects(remotePendingFingerprints(connection, async () => true, read));
  }
  await setMeta(key, { ...entry, inbox: { ...entry.inbox, key: crypto.randomUUID() } });
  assert.notEqual(await remoteNotificationConnection(), connection);
  await assert.rejects(remotePendingFingerprints(connection, async () => true, read));
  assert.equal(read.mock.callCount(), 0);
});

test('AI通知は完了済み・許可外の依頼を除き、本文を含まない安定した指紋だけを返す', async (t) => {
  const { entry, connection } = await fixture(t);
  const [done, a, b] = [customerNote(), customerNote(), customerNote()];
  const bookmark = { ...customerNote(), op: 'bookmark', url: 'https://example.org/' };
  entry.inbox.done = [done.requestId];
  await setMeta(key, entry);
  const read = t.mock.fn(async (token: string) => {
    assert.equal(token, entry.token);
    return reply(a, done, bookmark, b);
  });
  await assert.rejects(remotePendingFingerprints(connection, async () => false, read));
  assert.equal(read.mock.callCount(), 0);
  const hashes = await remotePendingFingerprints(connection, async () => true, read);
  assert.equal(read.mock.callCount(), 1);
  assert.equal(new Set(hashes).size, 2);
  for (const hash of hashes) assert.match(hash, /^[a-f0-9]{64}$/);
  assert.deepEqual(
    await remotePendingFingerprints(
      connection,
      async () => true,
      async () => reply(b, a),
    ),
    hashes,
  );
  assert.deepEqual(
    await remotePendingFingerprints(
      connection,
      async () => true,
      async () => reply(done),
    ),
    [],
  );
  assert.deepEqual(await getMeta(key), entry);
});

test('AI通知は不正な応答や照会中の接続解除を、未処理の依頼がない状態と取り違えない', async (t) => {
  const { connection } = await fixture(t);
  const a = customerNote();
  for (const response of [
    { status: 503, body: '{}' },
    { status: 200, body: 'invalid' },
    reply(a, a),
    reply({ ...a, op: 'invalid' }),
    reply(...Array.from({ length: 21 }, customerNote)),
  ])
    await assert.rejects(
      remotePendingFingerprints(
        connection,
        async () => true,
        async () => response,
      ),
    );
  await assert.rejects(
    remotePendingFingerprints(
      connection,
      async () => true,
      async () => {
        await setMeta(key, undefined);
        return reply(a);
      },
    ),
  );
});
