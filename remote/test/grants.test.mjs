import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, random, digest } from './runtime.mjs';

test('同じ共有のAIを一つだけ解除する。別の共有・AIからの操作は拒否し、検索用のデータを維持する', async (t) => {
  const { connect, publish, call, authorize, close, cloud } = await setup({ authLimit: 80, toolLimit: 120 });
  t.after(close);
  async function share() {
    const verifier = random();
    const code = await connect(digest(verifier));
    const { token } = await (await publish(null, 'pair', { verifier, code })).json();
    const data = {
      version: 1,
      scope: { tag: 'test', memos: false, files: false, allowed: ['note'] },
      items: [],
    };
    assert.equal((await publish(token, 'publish', data)).status, 200);
    return token;
  }
  const another = await share();
  const owner = await share();
  const grant = async (write) => authorize((await (await publish(owner, 'invite')).json()).code, write);
  const one = await grant(true),
    two = await grant(false);
  const files = cloud.files.size;
  const list = async (key) => (await (await publish(key, 'grants')).json()).grants;
  const grants = await list(owner);
  assert.equal(grants.length, 2);
  assert.deepEqual(grants.map((row) => row.write).sort(), [false, true]);
  const { target } = grants.find((row) => row.write);
  for (const row of grants) {
    assert.deepEqual(Object.keys(row).sort(), ['createdAt', 'host', 'target', 'write']);
    assert.equal(row.host, 'ai.example');
    assert.ok(Math.abs(Date.now() - row.createdAt) < 60000);
    assert.match(row.target, /^[\w-]+$/);
  }
  assert.deepEqual(await list(another), []);
  for (const key of [one, two, null]) {
    assert.equal((await publish(key, 'grants')).status, 401);
    assert.equal((await publish(key, 'revoke-grant', { target })).status, 401);
  }
  assert.equal((await publish(another, 'revoke-grant', { target })).status, 400);
  assert.equal((await publish(owner, 'grants', { cursor: target })).status, 400);
  for (const args of [{ target: 'unknown' }, { target, extra: 1 }, {}, null])
    assert.equal((await publish(owner, 'revoke-grant', args)).status, 400);
  assert.equal((await call(one, 'tools/list')).status, 200);
  assert.deepEqual(await (await publish(owner, 'revoke-grant', { target })).json(), { ok: true });
  assert.equal((await call(one, 'tools/list')).status, 401);
  assert.equal((await call(two, 'tools/list')).status, 200);
  assert.deepEqual(
    (await list(owner)).map((row) => row.write),
    [false],
  );
  assert.equal(cloud.files.size, files);
  assert.equal((await publish(owner, 'revoke-grant', { target })).status, 200);
  assert.equal((await call(two, 'tools/list')).status, 200);
});
