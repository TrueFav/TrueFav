import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { memoDifference } from '../src/lib/memo-difference';
import { notificationInbox } from '../src/lib/notification-inbox';
import { deviceIssues, loadNotificationIssues, reviewReason } from '../src/lib/notification-issues';
import { reviewReasons, type ChangeResult } from '../src/lib/mcp-results';
import { setLanguage } from '../src/lib/i18n';
import { officialServer } from '../src/lib/mcp-publisher';
import type { RemotePublisher } from '../src/lib/mcp-remote-connection';
import {
  receiveRemoteAuto,
  remoteAutoScope,
  remoteState,
  remoteNoticeIdentity,
  decideRemote,
  inspectRemote,
  approveRemoteBatch,
  remoteNotificationConnection,
} from '../src/lib/mcp-remote';
import { listPosts, setMeta, undoMcpChanges, getMeta } from '../src/lib/repository';
import type { McpRequest } from '../src/lib/mcp-request';
import { splitDigest } from '../src/lib/mcp-split';

const key = 'truefav-mcp-remote';
const none = { read: [], delivered: [] };
const now = Date.now();
const load = () => loadNotificationIssues({ backupAt: 0 });
async function setup() {
  const entry: RemotePublisher = {
    origin: officialServer,
    token: 's'.repeat(43),
    state: {
      updatedAt: now,
      tag: 'share',
      files: false,
      memos: true,
      digest: 'test',
      paused: false,
      problem: false,
      unverified: false,
    },
    inbox: {
      key: crypto.randomUUID(),
      automatic: false,
      autoApply: { note: now },
      allowed: ['note'],
      done: [],
    },
  };
  await setMeta(key, entry);
  const connection = (await remoteAutoScope())!.connection;
  return { connection, entry };
}
const note = (memo: string, at = now + 1): McpRequest => ({
  op: 'note',
  requestId: crypto.randomUUID(),
  memo,
  createdAt: new Date(at).toISOString(),
});

test('通知箱は既読・配信済みを別々に管理し、解消した警告を取り除く。バックアップの警告は30日後から', () => {
  const backupAt = now - 30 * 86400000;
  assert.deepEqual(deviceIssues({ backupAt }, now - 1), []);
  const issues = deviceIssues({ backupAt, backgroundReset: true, syncError: true }, now);
  const first = notificationInbox([], [], none, undefined, [...issues, ...issues]);
  assert.deepEqual(
    first.issues.map((x) => x.kind),
    ['sync', 'background', 'backup'],
  );
  assert.ok(first.issues.every((x) => !x.alert));
  const next = notificationInbox([], [], { read: [first.keys[0]], delivered: first.keys }, undefined, issues);
  assert.deepEqual(next.fresh, []);
  assert.equal(next.unread.length, 2);
  assert.deepEqual(notificationInbox([], [], next.history).history, none);
});

test('チェック、空白、絵文字、長いメモの比較は前後の表示内容を変えない', () => {
  for (const [a, b] of [
    ['文\n- [ ] 雪\n', '文\n- [x] 雪\n'],
    ['🎏', '🎐'],
    ['a', 'a\n'],
    ['', 'z'],
    ['b\n'.repeat(9700), 'a\n'.repeat(9700)],
  ]) {
    const { removed, added } = memoDifference(a, b);
    assert.equal(removed.map((f) => f.text).join(''), a);
    assert.equal(added.map((f) => f.text).join(''), b);
    assert.ok(added.length < 10);
  }
  assert.equal(memoDifference('a\n- [ ] 1', 'a\n- [x] 1').added.find((f) => f.changed)?.text, 'x');
});

test('保留理由を5言語で案内', () => {
  try {
    for (const reason of reviewReasons) {
      const variants = new Set(
        ['ja', 'en', 'ko', 'zh-CN', 'zh-TW'].map((lang) => {
          setLanguage(lang);
          return reviewReason(reason);
        }),
      );
      assert.equal(variants.size, 5, reason);
    }
  } finally {
    setLanguage('ja');
  }
});

test('保存直後にバックグラウンドの結果送信が中断。再受信では本文やカードIDを送らず、保留だけの再送と成功通知を重複させない', async () => {
  const { connection, entry } = await setup();
  const first = note('保存を一度だけ'),
    second = note('同じ受信の2つ目'),
    old = note('設定より前', now),
    unverified = note('出所不明');
  let rows = [first, second, old, unverified];
  let online = false;
  let reports = 0;
  const post = async (_token: string, id?: string) => {
    if (id) rows = rows.filter((r) => r.requestId !== id);
    return {
      status: 200,
      body: JSON.stringify(
        id
          ? { ok: true }
          : {
              supportsStatus: true,
              rows,
              serverTime: now + 2,
              verified: [first.requestId, second.requestId, old.requestId],
            },
      ),
    };
  };
  const expected: ChangeResult[] = [
    { requestId: first.requestId, status: 'applied' },
    { requestId: second.requestId, status: 'applied' },
    { requestId: old.requestId, status: 'review', reason: 'earlier' },
    { requestId: unverified.requestId, status: 'review', reason: 'unverified' },
  ];
  let got: ChangeResult[] = [];
  const pull = () =>
    receiveRemoteAuto(() => true, {
      connection,
      authorized: async () => true,
      post,
      report: async (_token, body) => {
        reports++;
        got = JSON.parse(body).results;
        return { status: online ? 200 : 503, body: JSON.stringify({ ok: online }) };
      },
    });
  assert.equal(await pull(), 2);
  assert.deepEqual(got, expected);
  assert.equal(rows.length, 4);
  assert.ok((await load()).some((i) => i.kind === 'receive'));
  online = true;
  assert.equal(await pull(), 0);
  assert.deepEqual(got, expected);
  assert.equal(rows.length, 2);
  assert.equal(await pull(), 0);
  assert.equal(reports, 2);
  assert.equal((await listPosts()).filter((x) => x.memo === '保存を一度だけ').length, 1);
  const issues = await load();
  assert.equal(
    issues.some((i) => i.kind === 'receive'),
    false,
  );
  assert.equal(issues.filter((i) => i.kind === 'applied').length, 1);
  assert.equal(issues.filter((i) => i.kind === 'review').length, 2);
  assert.ok(!JSON.stringify(issues).includes(entry.token));
  const legacy = await splitDigest(connection + ':' + old.requestId);
  const notices = notificationInbox(
    [],
    [legacy],
    { read: [], delivered: ['ai:' + legacy] },
    undefined,
    issues,
  );
  assert.equal(notices.ai.length, 0);
  assert.ok(!notices.fresh.includes('ai:' + legacy));
  assert.ok((await remoteState())?.appliedAt);
  await undoMcpChanges([first.requestId, second.requestId]);
  assert.equal(
    (await load()).some((i) => i.kind === 'applied'),
    false,
  );
  await setMeta(key, undefined);
  assert.deepEqual(await load(), []);
});

test('手動の見送り・一括承認も最終状態を通知してから作業ファイルを削除する', async (t) => {
  const { entry } = await setup();
  const a = note('反映しない'),
    b = note('反映する');
  const order: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL, init: RequestInit) => {
    const path = new URL(String(url)).pathname;
    const body = JSON.parse(String(init.body));
    if (path.endsWith('/pending'))
      return Response.json({
        supportsStatus: true,
        rows: [a, b].filter((x) => !body.id || x.requestId === body.id),
      });
    order.push(path.endsWith('/report') ? body.results[0].status : 'remove');
    return Response.json({ ok: true });
  });
  const shown = await inspectRemote(entry.inbox.key);
  assert.equal(await decideRemote(entry.inbox.key, shown[0], false), 'dismissed');
  assert.equal((await approveRemoteBatch(entry.inbox.key, [shown[1]])).applied, 1);
  assert.deepEqual(order, ['dismissed', 'remove', 'applied', 'remove']);
  assert.deepEqual((await getMeta<RemotePublisher>(key))?.inbox.outcomes, []);
  await undoMcpChanges([b.requestId]);
});

test('期限切れの接続は同じ端末の通知先だけ照合し、通知を開いても送信しない', async () => {
  const { entry, connection } = await setup();
  entry.state.updatedAt = now - 8 * 86400000;
  await setMeta(key, entry);
  assert.equal(await remoteNotificationConnection(), undefined);
  assert.equal(await remoteNoticeIdentity(), connection);
  assert.deepEqual(
    (await load()).map((i) => i.kind),
    ['expiry'],
  );
  assert.deepEqual(await loadNotificationIssues({ includeAI: false, backupAt: 0 }), []);
});
