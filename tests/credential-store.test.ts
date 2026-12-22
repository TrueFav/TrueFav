import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { commitWrites, request } from '../src/lib/indexed-db';
import { openLibrary } from '../src/lib/profile-context';
import {
  isCredentialKey,
  migrateCredentials,
  protectCredential,
  readCredential,
  sameCredential,
} from '../src/lib/credential-store';

const main = 'truefav:sync-credentials';
const profile = 'truefav:profile-account:' + 'a'.repeat(64);
const publisher = 'truefav-mcp-remote';
const cloud = {
  provider: 'dropbox',
  accountId: 'test-123',
  clientId: 'test-only',
  address: 'test@example.invalid',
  token: 'fixture-credential-A',
  refreshToken: 'fixture-credential-B',
  expiresAt: 1234567890,
};
const remote = {
  token: 'fixture-secret-C',
  origin: 'https://mcp.example.invalid',
  inbox: { key: 'fixture-inbox', done: [] },
  state: { paused: false },
};

async function fixture(t: TestContext) {
  const db = await openLibrary('test-credentials-' + crypto.randomUUID());
  t.after(async () => {
    db.close();
    await request(indexedDB.deleteDatabase(db.name));
  });
  const raw = (key: string) => request(db.transaction('meta').objectStore('meta').get(key));
  const put = async (key: string, data: unknown) => {
    const tx = db.transaction('meta', 'readwrite');
    await commitWrites(tx, () => {
      tx.objectStore('meta').put(data, key);
    });
  };
  return { db, put, raw };
}

test('通常同期・追加アカウント・クラウドMCPの旧トークンを平文で残さず、接続先を維持する', async (t) => {
  const { db, put, raw } = await fixture(t);
  const rows = new Map<string, unknown>([
    [main, cloud],
    [profile, cloud],
    [publisher, remote],
  ]);
  for (const [key, data] of rows) await put(key, data);
  await put('unrelated', { token: 'other' });
  await migrateCredentials(db);
  for (const [key, data] of rows) {
    const stored = await raw(key);
    assert.equal(stored.token, undefined);
    assert.equal(stored.refreshToken, undefined);
    assert.equal(stored.sealedTokens.iv.byteLength, 12);
    assert.ok(stored.sealedTokens.bytes.byteLength > 16);
    assert.ok(!JSON.stringify(stored).includes('fixture-secret'));
    assert.ok(!JSON.stringify(stored).includes('fixture-credential'));
    assert.deepEqual((await readCredential(db, key)).value, data);
    await migrateCredentials(db);
    assert.deepEqual(await raw(key), stored);
  }
  assert.equal((await raw(main)).accountId, cloud.accountId);
  assert.deepEqual((await raw(publisher)).inbox, remote.inbox);
  assert.deepEqual(await raw('unrelated'), { token: 'other' });
  const keys = await request(indexedDB.open('truefav-device-credentials'));
  try {
    const key: CryptoKey = await request(keys.transaction('keys').objectStore('keys').get('cloud-v1'));
    assert.equal(key.extractable, false);
    assert.equal(key.algorithm.name, 'AES-GCM');
    assert.equal((key.algorithm as AesKeyAlgorithm).length, 256);
  } finally {
    keys.close();
  }
});

test('更新・解除・別アカウントへの移動やMCPの接続先変更時に以前の認証情報を使わない', async (t) => {
  const { db, put, raw } = await fixture(t);
  await put(profile, cloud);
  const { stored, value } = await readCredential(db, profile);
  assert.deepEqual(value, cloud);
  assert.ok(sameCredential(stored, await raw(profile)));
  assert.ok(!sameCredential(stored, await protectCredential(profile, cloud)));
  assert.ok(!sameCredential(stored, undefined));
  await put(main, stored);
  await assert.rejects(readCredential(db, main));
  await put(profile, { ...(await raw(profile)), accountId: 'changed' });
  await assert.rejects(readCredential(db, profile));
  const changed = await raw(main);
  new Uint8Array(changed.sealedTokens.bytes)[0] ^= 1;
  assert.ok(!sameCredential(stored, changed));
  await put(profile, changed);
  await assert.rejects(readCredential(db, profile));

  await put(publisher, await protectCredential(publisher, remote));
  const old = await raw(publisher);
  await put(publisher, { ...old, inbox: { ...old.inbox, done: ['approved'] } });
  assert.deepEqual((await readCredential<typeof remote>(db, publisher)).value?.inbox.done, ['approved']);
  await put(publisher, { ...old, origin: 'https://new.example.invalid' });
  await assert.rejects(readCredential(db, publisher));
  await put(publisher, { ...old, token: 'ambiguous' });
  await assert.rejects(readCredential(db, publisher));
  assert.equal(await protectCredential(main, null), null);
  assert.equal(await protectCredential(main, undefined), undefined);
  assert.equal(isCredentialKey('truefav:profile-account-removed:test'), false);
});

test('暗号化中の接続解除を取り消さず、暗号化に失敗した場合は既存データを維持する', async (t) => {
  const { db, put, raw } = await fixture(t);
  await put(main, cloud);
  const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
  const intercepted = t.mock.method(
    crypto.subtle,
    'encrypt',
    async (...args: Parameters<SubtleCrypto['encrypt']>) => {
      await put(main, null);
      return encrypt(...args);
    },
  );
  assert.equal((await readCredential(db, main)).value, null);
  assert.equal(await raw(main), null);
  intercepted.mock.restore();
  await put(main, cloud);
  t.mock.method(crypto.subtle, 'encrypt', async () => {
    throw new Error('test');
  });
  await assert.rejects(migrateCredentials(db));
  assert.deepEqual(await raw(main), cloud);
});
