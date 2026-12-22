import { commitWrites, request } from './indexed-db';
import { mainDatabase } from './profile-context';
import { deriveProfileKey, profileSalt, sealProfile, verifyProfileKey } from './profile-crypto';
import type { profileStore } from './profile-cloud-store';

export type ProfileStore = ReturnType<typeof profileStore>;
export type Descriptor = {
  version: 1;
  id: string;
  name: string;
  lock?: { salt: string; proof: string };
};
export interface Profile {
  descriptor: Descriptor;
  account?: string;
  enabled: boolean;
  writer: string;
  idle: number;
}
const catalogKey = 'truefav:profiles:1';
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const validName = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.trim() === value &&
  value.length > 0 &&
  value.length <= 48 &&
  !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value);

function check(condition: unknown): asserts condition {
  if (!condition) throw new Error('Invalid profile');
}
function parseDescriptor(value: Descriptor, id: string): Descriptor {
  check(value?.version === 1 && value.id === id && idPattern.test(id) && validName(value.name));
  const descriptor: Descriptor = { version: 1, id, name: value.name };
  if ('lock' in value) {
    const lock = value.lock;
    check(
      lock &&
        typeof lock.salt === 'string' &&
        lock.salt.length <= 128 &&
        lock.salt.length >= 16 &&
        typeof lock.proof === 'string' &&
        lock.proof.length <= 2048 &&
        lock.proof.length > 0,
    );
    descriptor.lock = { salt: lock.salt, proof: lock.proof };
  }
  return descriptor;
}

export function sameDescriptor(a: Descriptor, b: Descriptor) {
  return JSON.stringify(parseDescriptor(a, a.id)) === JSON.stringify(parseDescriptor(b, b.id));
}

function validated(value: Profile[]): Profile[] {
  check(Array.isArray(value));
  const seen = new Set<string>();
  return value.map((row) => {
    const descriptor = parseDescriptor(row.descriptor, row.descriptor.id);
    check(!seen.has(descriptor.id) && idPattern.test(row.writer));
    seen.add(descriptor.id);
    check(row.account === undefined || /^[a-f0-9]{64}$/.test(row.account));
    check(
      typeof row.enabled === 'boolean' &&
        (!row.enabled || !!row.account) &&
        [1, 5, 15, 30].includes(row.idle),
    );
    return { ...row, descriptor };
  });
}

// メインに置くのは切り替えに必要な情報だけ。パスワードや復号鍵は保存しない。
export async function profiles(): Promise<Profile[]> {
  const db = await mainDatabase();
  const data = await request(db.transaction('meta').objectStore('meta').get(catalogKey));
  return validated(data === undefined ? [] : data);
}
async function update(edit: (rows: Profile[], meta: IDBObjectStore) => void | Promise<void>) {
  const tx = (await mainDatabase()).transaction('meta', 'readwrite');
  const store = tx.objectStore('meta');
  await commitWrites(tx, async () => {
    const current = await request(store.get(catalogKey));
    const rows = validated(current === undefined ? [] : current);
    await edit(rows, store);
    store.put(validated(rows), catalogKey);
  });
  if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel('truefav-profile-options');
    channel.postMessage('changed');
    channel.close();
  }
}
// 追加の認証を解除したとき、同じアカウントのメイン接続で自動的に再開しない。
export async function disconnectProfileAccount(id: string, forget: (meta: IDBObjectStore) => Promise<void>) {
  await update(async (rows, meta) => {
    await forget(meta);
    for (const row of rows) if (row.account === id) row.enabled = false;
  });
}
export async function createProfile(
  name: string,
  password?: string,
  account?: string,
  idle = 5,
): Promise<Profile> {
  const id = crypto.randomUUID();
  name = name.trim();
  check(validName(name));
  const descriptor: Descriptor = { version: 1, id, name };
  if (password !== undefined) {
    check(password.trim().length >= 12 && password.length <= 1024);
    const salt = profileSalt();
    const key = await deriveProfileKey(id, password, salt);
    descriptor.lock = {
      salt,
      proof: await sealProfile(key, 'truefav:profile:' + id, JSON.stringify([id, name])),
    };
  }
  const value = { descriptor, account, enabled: !!account, writer: crypto.randomUUID(), idle };
  await update((rows) => {
    check(!rows.some((p) => p.descriptor.name === name));
    rows.push(value);
  });
  return value;
}

export async function unlockProfile(descriptor: Descriptor, password: string) {
  const { id, lock } = descriptor;
  check(lock);
  const key = await deriveProfileKey(id, password, lock.salt);
  await verifyProfileKey(descriptor, key);
  return key;
}

export async function readDescriptor(store: ProfileStore, id: string) {
  check(idPattern.test(id));
  const raw = await store.read(id + '.profile');
  if (raw === undefined) return;
  check(raw.length < 4096);
  return parseDescriptor(JSON.parse(raw), id);
}

// 端末で選ぶ前の照会では、カードを含む .data をダウンロードしない。
export async function discoverProfiles(store: ProfileStore) {
  const rows: Descriptor[] = [];
  for (const file of await store.list()) {
    if (!file.endsWith('.profile') || !idPattern.test(file.slice(0, -8))) continue;
    const descriptor = await readDescriptor(store, file.slice(0, -8));
    if (descriptor) rows.push(descriptor);
  }
  return rows;
}

export async function selectProfiles(account: string, options: Descriptor[], chosen: ReadonlySet<string>) {
  await update((rows) => {
    for (const d of options) {
      const found = rows.find((p) => p.descriptor.id === d.id);
      if (found) {
        check(found.account === account && sameDescriptor(found.descriptor, d));
        found.enabled = chosen.has(d.id);
      } else if (chosen.has(d.id)) {
        rows.push({ account, descriptor: d, enabled: true, writer: crypto.randomUUID(), idle: 5 });
      }
    }
  });
}
export async function setProfileSync(id: string, account: string, enabled: boolean) {
  await update((rows) => {
    const row = rows.find((p) => p.descriptor.id === id);
    check(row && (!row.account || row.account === account));
    row.account = account;
    row.enabled = enabled;
  });
}
export async function setIdle(id: string, idle: number) {
  await update((rows) => {
    const row = rows.find((p) => p.descriptor.id === id);
    check(row?.descriptor.lock);
    row.idle = idle;
  });
}
