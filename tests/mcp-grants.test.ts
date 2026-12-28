import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { setMeta } from '../src/lib/repository';
import { remoteKey } from '../src/lib/mcp-remote-connection';
import { listApprovedAI, revokeApprovedAI } from '../src/lib/mcp-grants';

test('許可一覧を明示的に取得し、選択した許可だけを解除する。共有切り替え後は送らない', async (t) => {
  const key = 'sharing-test';
  const origin = 'https://ai.example.test';
  const token = 'a'.repeat(43);
  const entry = { origin, token, inbox: { key } };
  const original = globalThis.fetch;
  t.after(async () => {
    globalThis.fetch = original;
    await setMeta(remoteKey, undefined);
  });
  const calls: string[] = [];
  let enabled = false;
  const row = { host: 'example.test', createdAt: 1234, target: 'first', write: null };
  let reply: unknown = { ok: true, grants: [row], cursor: 'next' };
  globalThis.fetch = async (url, options) => {
    const action = String(url).split('/').pop()!;
    calls.push(action);
    assert.equal(url, origin + '/publisher/' + action);
    const authorization = new Headers(options?.headers).get('Authorization');
    if (action === 'capabilities') {
      assert.equal(authorization, null);
      return Response.json({ grantManagement: enabled });
    }
    assert.equal(authorization, 'Bearer ' + token);
    if (action === 'revoke-grant') {
      assert.deepEqual(JSON.parse(String(options?.body)), { target: 'first' });
      return Response.json({ ok: true });
    }
    if (calls.length === 4) assert.deepEqual(JSON.parse(String(options?.body)), { cursor: 'next' });
    return Response.json(reply);
  };
  await setMeta(remoteKey, entry);
  assert.deepEqual(calls, []);
  assert.equal(await listApprovedAI(key), undefined);
  enabled = true;
  const page = await listApprovedAI(key);
  assert.deepEqual(page?.grants, [row]);
  reply = { ok: true, grants: [{ ...row, target: 'second', write: true }] };
  assert.equal((await listApprovedAI(key, page?.cursor))?.grants[0].write, true);
  await revokeApprovedAI(key, page!.grants[0].target);
  assert.deepEqual(calls, ['capabilities', 'capabilities', 'grants', 'grants', 'revoke-grant']);
  reply = { ok: true, grants: [{ ...row, host: 'example.test/private' }] };
  await assert.rejects(listApprovedAI(key), /Invalid grant list/);
  await setMeta(remoteKey, { ...entry, inbox: { key: 'other' } });
  await assert.rejects(revokeApprovedAI(key, 'first'), /MCP not active/);
  assert.equal(calls.length, 7);
});
