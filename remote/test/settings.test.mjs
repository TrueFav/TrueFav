import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, digest, random } from './runtime.mjs';

test('共有設定の変更は旧索引と未使用コードを止め、発行済みの読み取り権限を保つ', async (t) => {
  const { connect, close, publish, authorize, call, db } = await setup();
  t.after(close);
  const verifier = random();
  const code = await connect(digest(verifier));
  const { token } = await (await publish(null, 'pair', { code, verifier })).json();
  const scope = { tag: 'test', files: false, memos: false, allowed: [] };
  const snapshot = { version: 1, scope, items: [] };
  assert.equal((await publish(token, 'publish', snapshot)).status, 200);
  const invite = async () => (await (await publish(token, 'invite')).json()).code;
  const reader = await authorize(await invite());
  await invite();
  const listing = () => call(reader, 'tools/list');
  const settings = async () => db.prepare('SELECT invite,share_days,digest FROM connections').first();
  const before = await settings();
  assert.ok(before.digest && before.invite);
  assert.equal((await publish(null, 'settings', { shareDays: 30 })).status, 401);
  assert.equal((await publish(random(), 'settings', { shareDays: 30 })).status, 401);
  for (const bad of [{ shareDays: 31 }, { shareDays: '30' }, { shareDays: 30, unrelated: true }, {}])
    assert.equal((await publish(token, 'settings', bad)).status, 400);
  assert.deepEqual(await settings(), before);
  assert.equal((await listing()).status, 200);
  for (const days of [30, 7]) {
    const response = await publish(token, 'settings', { shareDays: days });
    assert.deepEqual(await response.json(), { ok: true, shareDays: days });
    assert.deepEqual(await settings(), { invite: null, share_days: days, digest: null });
    assert.equal((await listing()).status, 409);
    const next = days === 30 ? { ...scope, allowed: ['note'], phixiv: true, phixivImages: true } : scope;
    assert.equal((await publish(token, 'publish', { ...snapshot, scope: next })).status, 200);
    const { result } = await (await listing()).json();
    assert.ok(result.tools.some((tool) => tool.name === 'get_bookmark'));
    assert.ok(!result.tools.some((tool) => tool.name === 'create_note'));
    assert.equal(JSON.stringify(result.tools).includes('phixivImageUrl'), days === 30);
  }
});
