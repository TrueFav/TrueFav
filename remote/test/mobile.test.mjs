import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, random, digest, app } from './runtime.mjs';

test('the native publisher needs its own origin, pairing proof and token', async (t) => {
  const mobile = 'truefav://io.github.truefav.mobile';
  const extension = 'chrome-extension://fccbmenenimjnpoimmbdpjmdbelmikeo';
  const { post, connect, close } = await setup({ publisherOrigins: [app, extension, mobile].join(' ') });
  t.after(close);
  const capabilities = (Origin) => post('/publisher/capabilities', {}, { Origin });
  for (const allowed of [app, extension, mobile]) assert.equal((await capabilities(allowed)).status, 200);
  for (const other of ['https://localhost', 'capacitor://localhost', mobile + '.example', 'null'])
    assert.equal((await capabilities(other)).status, 403);

  const request = (action, data = {}, token) =>
    post('/publisher/' + action, data, {
      Origin: mobile,
      ...(token && { Authorization: 'Bearer ' + token }),
    });
  assert.equal((await request('pending')).status, 401);
  const verifier = random();
  const code = await connect(digest(verifier));
  const paired = await request('pair', { code, verifier });
  assert.equal(paired.status, 200);
  const { token } = await paired.json();
  const scope = { tag: '資料', memos: true, files: false, allowed: [] };
  assert.equal((await request('publish', { version: 1, scope, items: [] }, token)).status, 200);
  assert.equal((await request('disconnect', {}, token)).status, 200);
  assert.equal((await request('publish', { version: 1, scope, items: [] }, token)).status, 401);
});
