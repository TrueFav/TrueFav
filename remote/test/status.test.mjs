import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, digest, random } from './runtime.mjs';

const id = 'web-' + 'a'.repeat(64);
const date = '2026-12-16T00:00:00.000Z';
const original =
  '📌 試験用\r\n  - [ ] 予定  \r\n> 1. [X] 確認\r\n```\r\n- [ ] コード\r\n```\r\n* [ ] 完了\r\n';
const snapshot = () => ({
  version: 1,
  scope: { tag: 'AI用', memos: true, files: false, allowed: ['replace', 'note'] },
  items: [
    {
      kind: 'note',
      id,
      title: '試験',
      author: '',
      text: '',
      memo: original,
      tags: ['AI用'],
      savedAt: date,
      updatedAt: date,
    },
  ],
});

async function fixture(t) {
  const runtime = await setup({ authLimit: 80, toolLimit: 120 });
  t.after(runtime.close);
  const { connect, publish, authorize, call } = runtime;
  async function pair() {
    const verifier = random();
    const code = await connect(digest(verifier));
    const { token } = await (await publish(null, 'pair', { code, verifier })).json();
    assert.equal((await publish(token, 'publish', snapshot())).status, 200);
    return token;
  }
  const token = await pair();
  const grant = async (owner = token, write = true) =>
    authorize((await (await publish(owner, 'invite')).json()).code, write);
  const writer = await grant();
  async function send(name, args = {}, key = writer) {
    return (await call(key, 'tools/call', { name, arguments: args })).json();
  }
  async function tool(...args) {
    const { result, error } = await send(...args);
    assert.ok(result?.structuredContent, JSON.stringify(error ?? result?.content));
    return result.structuredContent;
  }
  const check = (requestId, key) => tool('get_change_status', { requestId }, key);
  const report = async (results, owner = token) => {
    const response = await publish(owner, 'report', { results });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
  };
  const pending = async (params = { verify: true }) => (await publish(token, 'pending', params)).json();
  return { ...runtime, token, writer, grant, pair, send, tool, check, report, pending };
}

test('接続先の古い説明に頼らず、新旧の操作で受付と反映結果を区別できる', async (t) => {
  const { call, writer, send, pending, check } = await fixture(t);
  const { result } = await (await call(writer, 'tools/list')).json();
  const tools = new Map(result.tools.map((tool) => [tool.name, tool]));
  assert.ok(tools.has('get_change_status'));
  assert.ok(tools.has('set_checklist_item'));
  assert.ok(tools.get('replace_memo').inputSchema.properties.readVersion);
  for (const name of ['create_note', 'replace_memo', 'set_checklist_item']) {
    const { description } = tools.get(name);
    assert.match(description, /自動反映.*queued.*get_change_status/);
    assert.doesNotMatch(description, /承認待ち/);
  }
  const { result: reply } = await send('replace_memo', { id, memo: '版を持たないクライアント' });
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  assert.match(reply.content[1].text, /自動反映.*get_change_status.*再送せず/);
  assert.doesNotMatch(reply.content[1].text, /版を持たない/);
  const { requestId } = reply.structuredContent;
  assert.deepEqual(await check(requestId), reply.structuredContent);
  const batch = await pending();
  assert.equal(batch.rows.length, 1);
  assert.equal(batch.versionVerified?.[requestId], undefined);
});

test('チェック欄を複数まとめて指定し、読み取り時の版・改行・字下げ・既存のチェックを維持する', async (t) => {
  const { tool, send, check, pending, token, publish } = await fixture(t);
  const { readVersion, checklistLines } = await tool('get_bookmark', { id });
  assert.ok(readVersion);
  assert.deepEqual(checklistLines, [
    { line: 2, checked: false },
    { line: 3, checked: true },
    { line: 7, checked: false },
  ]);
  const name = 'set_checklist_item';
  const args = { id, lines: [2, 3, 7], checked: true, readVersion };
  for (const bad of [
    { lines: [1] },
    { lines: [2, 5] },
    { lines: [0] },
    { lines: [1.5] },
    { lines: [] },
    { checked: 'true' },
    { memo: '本文' },
    { readVersion: undefined },
    { readVersion: 'wrong' },
  ])
    assert.equal((await send(name, { ...args, ...bad })).result.isError, true);
  assert.deepEqual(await tool(name, { ...args, lines: [3] }), { status: 'unchanged' });
  assert.deepEqual((await pending()).rows, []);
  const first = await tool(name, args);
  assert.equal(first.status, 'queued');
  assert.deepEqual(await check(first.requestId), first);
  assert.deepEqual(await tool(name, args), first);
  const { rows, verified, versionVerified, supportsStatus } = await pending();
  assert.equal(supportsStatus, true);
  assert.equal(rows.length, 1);
  assert.deepEqual(verified, [first.requestId]);
  assert.ok(versionVerified[first.requestId]);
  assert.equal(rows[0].op, 'replace');
  assert.equal(rows[0].memo, original.replace('[ ] 予定', '[x] 予定').replace('[ ] 完了', '[x] 完了'));
  const off = await tool(name, { ...args, checked: false, lines: [3] });
  assert.equal((await pending({ id: off.requestId })).rows[0].memo, original.replace('[X]', '[ ]'));
  const changed = snapshot();
  changed.items[0].memo = original + '追記';
  assert.equal((await publish(token, 'publish', changed)).status, 200);
  assert.equal((await send(name, args)).result.isError, true);
});

test('反映状況は同じ書き込み認可と操作権限に限定し、確定後に古い報告を受けても維持する', async (t) => {
  const { call, send, token, publish, writer, tool, check, report, grant, pair, db, pending } =
    await fixture(t);
  const next = await grant();
  const reader = await grant(token, false);
  const other = await pair();
  const separate = await grant(other);
  const names = async (key) => (await (await call(key, 'tools/list')).json()).result.tools.map((t) => t.name);
  for (const name of ['get_change_status', 'set_checklist_item']) {
    assert.ok((await names(writer)).includes(name));
    assert.ok(!(await names(reader)).includes(name));
  }
  const { requestId } = await tool('create_note', { memo: '非公開テスト' });
  assert.equal((await send('get_change_status', { requestId }, reader)).error.code, -32602);
  for (const key of [next, separate])
    assert.deepEqual(await check(requestId, key), { requestId, status: 'unknown' });
  const applied = { requestId, status: 'applied' };
  assert.equal((await publish(null, 'report', { results: [applied] })).status, 401);
  assert.equal((await publish(writer, 'report', { results: [applied] })).status, 401);
  await report([applied], other);
  assert.equal((await check(requestId)).status, 'queued');
  assert.equal((await pending({})).supportsStatus, true);
  const review = { requestId, status: 'review', reason: 'conflict' };
  const untracked = { ...applied, requestId: crypto.randomUUID() };
  for (const invalid of [
    [],
    [review, review],
    [{ requestId, status: 'review' }],
    [{ ...review, reason: 'free text' }],
    [{ ...applied, reason: 'version' }],
    [{ ...applied, memo: '不可' }],
    [{ ...applied, status: 'queued' }],
    [{ ...applied, requestId: 'invalid' }],
    Array.from({ length: 21 }, () => ({ ...review, requestId: crypto.randomUUID() })),
  ])
    assert.equal((await publish(token, 'report', { results: invalid })).status, 400);
  await report([untracked, review]);
  assert.deepEqual(await check(requestId), review);
  assert.equal((await check(untracked.requestId)).status, 'unknown');
  assert.equal((await pending()).rows.length, 1);
  await report([applied]);
  await report([review]);
  await report([{ requestId, status: 'dismissed' }]);
  assert.equal((await publish(token, 'remove', { id: requestId })).status, 200);
  assert.deepEqual(await check(requestId), applied);
  const restricted = snapshot();
  restricted.scope.allowed = ['replace'];
  assert.equal((await publish(token, 'publish', restricted)).status, 200);
  assert.equal((await check(requestId)).status, 'unknown');
  assert.equal((await publish(token, 'disconnect')).status, 200);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM change_status').first()).n, 0);
});

test('同時再送を1件にし、確定後は再送キーを照合。旧端末による削除、期限切れは結果不明', async (t) => {
  const { db, token, publish, send, tool, report, pending, check } = await fixture(t);
  const memo = '照合するだけのメモ';
  const retryKey = 'task-batch-41';
  const make = () => tool('create_note', { memo, retryKey });
  const duplicates = await Promise.all([make(), make()]);
  const [requestId] = duplicates.map((r) => r.requestId);
  assert.ok(requestId && duplicates.every((x) => x.requestId === requestId));
  assert.equal((await pending()).rows.length, 1);
  const stored = JSON.stringify(await db.prepare('SELECT * FROM change_status').all());
  for (const key of [memo, retryKey, id, token]) assert.ok(!stored.includes(key));
  assert.equal((await send('create_note', { memo: '別の内容', retryKey })).result.isError, true);
  await report([{ requestId, status: 'dismissed' }]);
  assert.equal((await publish(token, 'remove', { id: requestId })).status, 200);
  assert.deepEqual(await make(), { requestId, status: 'dismissed' });
  assert.equal((await pending()).rows.length, 0);
  const fresh = await tool('create_note', { memo });
  assert.notEqual(fresh.requestId, requestId);
  assert.equal((await publish(token, 'remove', { id: fresh.requestId })).status, 200);
  assert.equal((await check(fresh.requestId)).status, 'unknown');
  await db.prepare('UPDATE change_status SET created=1').run();
  assert.equal((await check(requestId)).status, 'unknown');
  assert.notEqual((await make()).requestId, requestId);
});

test('クラウドへの送信後に応答が失われても二重送信せず、端末から結果が届いたら確認できる', async (t) => {
  const { cloud, check, tool, report, pending } = await fixture(t);
  const originalHandle = cloud.handle;
  cloud.handle = async (request) => {
    const response = await originalHandle(request);
    return request.url.endsWith('/files/upload') ? new Response(null, { status: 503 }) : response;
  };
  const write = () => tool('create_note', { memo: '一度だけ' });
  const uncertain = await write();
  assert.equal(uncertain.status, 'unknown');
  cloud.handle = originalHandle;
  assert.deepEqual(await write(), uncertain);
  assert.equal((await pending()).rows.length, 1);
  const result = { requestId: uncertain.requestId, status: 'applied' };
  await report([result]);
  assert.deepEqual(await check(uncertain.requestId), result);
});

test('100件を超えた結果の記録は古いものから外し、利用者のクラウド上の依頼を残す', async (t) => {
  const { db, check, tool, pending } = await fixture(t);
  const first = await tool('create_note', { memo: '古い依頼' });
  await db
    .prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<99)
      INSERT INTO change_status (connection, request_id, audience, op, fingerprint, status, created)
      SELECT connection, 'test-'||i, audience, op, fingerprint, 'applied', created FROM change_status, n`,
    )
    .run();
  const last = await tool('create_note', { memo: '新しい依頼' });
  assert.equal((await db.prepare('SELECT count(*) AS n FROM change_status').first()).n, 100);
  assert.equal((await check(first.requestId)).status, 'unknown');
  assert.equal((await check(last.requestId)).status, 'queued');
  assert.equal((await pending()).rows.length, 2);
});
