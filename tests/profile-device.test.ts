import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deriveProfileKey,
  openProfile,
  prepareDeviceWrap,
  profileSalt,
  sealProfile,
  unwrapDeviceKey,
} from '../src/lib/profile-crypto';
import type { Descriptor } from '../src/lib/profiles';

const passphrase = '夜明けの山道と柑橘と文庫本';
async function sample() {
  const id = crypto.randomUUID();
  const salt = profileSalt();
  const key = await deriveProfileKey(id, passphrase, salt);
  const name = '試験用';
  const proof = await sealProfile(key, 'truefav:profile:' + id, JSON.stringify([id, name]));
  const profile: Descriptor = { version: 1, id, name, lock: { salt, proof } };
  return { key, profile };
}

const device = () =>
  crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);

test('端末用の登録後もパスワードと端末認証で同じ保存データを開け、復号鍵は書き出せない', async () => {
  const { key, profile } = await sample();
  const original = structuredClone(profile);
  const before = await sealProfile(key, 'sample', '以前のメモ');
  const local = await device();
  const wrap = await prepareDeviceWrap(profile, passphrase);
  const stored = await wrap(local, 'local');
  assert.equal(stored.iv.length, 12);
  assert.equal(stored.data.byteLength, 48);
  const unlocked = await unwrapDeviceKey(profile, local, 'local', stored);
  assert.equal(unlocked.extractable, false);
  assert.deepEqual(unlocked.usages, ['encrypt', 'decrypt']);
  assert.equal(await openProfile(unlocked, 'sample', before), '以前のメモ');
  const after = await sealProfile(unlocked, 'sample', '新しいメモ');
  assert.equal(await openProfile(key, 'sample', after), '新しいメモ');
  assert.deepEqual(profile, original);
});

test('パスワード、登録先、プロファイル、暗号化した鍵の照合が失敗した場合は開かない', async () => {
  const { profile } = await sample();
  await assert.rejects(prepareDeviceWrap({ ...profile, lock: undefined }, passphrase));
  await assert.rejects(prepareDeviceWrap(profile, '別の一覧のパスワード'));
  const local = await device();
  const wrap = await prepareDeviceWrap(profile, passphrase);
  const sealed = await wrap(local, 'one');
  await assert.rejects(unwrapDeviceKey(profile, await device(), 'one', sealed));
  await assert.rejects(unwrapDeviceKey(profile, local, 'two', sealed));
  await assert.rejects(unwrapDeviceKey({ ...profile, id: crypto.randomUUID() }, local, 'one', sealed));
  await assert.rejects(unwrapDeviceKey({ ...profile, name: '別の一覧' }, local, 'one', sealed));
  new Uint8Array(sealed.data)[0] ^= 1;
  await assert.rejects(unwrapDeviceKey(profile, local, 'one', sealed));
});
