import { commitWrites, request } from './indexed-db';
import { uiText } from './i18n';
import { UserError } from './user-error';

// アクセストークンを平文の設定として残さない。
// 同じブラウザの同じ生成元で動くコードからの使用を制限する仕組みではない。
const keyDatabase = 'truefav-device-credentials';
const secretKey = 'cloud-v1';
const main = 'truefav:sync-credentials';
const publisher = 'truefav-mcp-remote';
const prefix = 'truefav:profile-account:';
const encoder = new TextEncoder();

type RecordData = Record<string, unknown>;

export function isCredentialKey(key: string) {
  return (
    key === main || key === publisher || key.startsWith(prefix) || key.startsWith('truefav:feed-secret:')
  );
}

function record(input: unknown): input is RecordData {
  return !!input && typeof input === 'object' && !Array.isArray(input);
}

function legacy(data: unknown) {
  return record(data) && ('token' in data || 'refreshToken' in data);
}

function unavailable() {
  return new UserError(
    uiText(
      '保存先の認証情報を開けません。ブラウザの保存設定と接続先を確認してください。',
      'Could not unlock saved credentials. Check browser storage and the connected account.',
    ),
  );
}

async function deviceKey(create: boolean) {
  const opening = indexedDB.open(keyDatabase, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore('keys');
  const db = await request(opening);
  try {
    const found = await request<CryptoKey | undefined>(
      db.transaction('keys').objectStore('keys').get(secretKey),
    );
    if (found) return found;
    if (!create) throw unavailable();
    // 作成中に別のタブが先に保存した鍵を上書きしない。鍵を保存できなければ接続情報も変更しない。
    const fresh = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ]);
    const tx = db.transaction('keys', 'readwrite', { durability: 'strict' });
    let selected = fresh;
    await commitWrites(tx, async () => {
      const keys = tx.objectStore('keys');
      const other = await request<CryptoKey | undefined>(keys.get(secretKey));
      if (other) selected = other;
      else keys.add(fresh, secretKey);
    });
    return selected;
  } finally {
    db.close();
  }
}

// 受信箱の処理済み番号などは別のトランザクションでも変わる。送信先やアカウントを決める項目に結び付ける。
function params(key: string, data: RecordData, iv: Uint8Array<ArrayBuffer>) {
  const additionalData = encoder.encode(
    JSON.stringify([
      secretKey,
      key,
      data.provider,
      data.clientId,
      data.address,
      data.accountId,
      data.href,
      data.authURL,
      data.storageApi,
      data.origin,
      data.expiresAt,
      record(data.inbox) ? data.inbox.key : null,
    ]),
  );
  return { name: 'AES-GCM', iv, additionalData, tagLength: 128 };
}

export async function protectCredential(key: string, input: unknown): Promise<unknown> {
  if (!isCredentialKey(key) || !record(input) || !legacy(input)) return input;
  if ('sealedTokens' in input) throw unavailable();
  const { token, refreshToken, ...data } = input;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = encoder.encode(JSON.stringify({ token, refreshToken }));
  const bytes = await crypto.subtle.encrypt(params(key, data, iv), await deviceKey(true), plain);
  return { ...data, sealedTokens: { version: 1, iv, bytes } };
}

async function openStored(key: string, input: unknown) {
  if (!record(input) || !('sealedTokens' in input)) return input;
  const { sealedTokens: box, ...data } = input;
  if (
    !record(box) ||
    box.version !== 1 ||
    !(box.iv instanceof Uint8Array) ||
    box.iv.length !== 12 ||
    !(box.bytes instanceof ArrayBuffer) ||
    box.bytes.byteLength < 16 ||
    legacy(data)
  )
    throw unavailable();
  try {
    const plain = await crypto.subtle.decrypt(
      params(key, data, new Uint8Array(box.iv)),
      await deviceKey(false),
      box.bytes,
    );
    const credentials: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plain));
    if (!record(credentials)) throw unavailable();
    return { ...data, ...credentials };
  } catch {
    throw unavailable();
  }
}

// 古い設定は一度復号まで確認してから、まだ同じ内容の場合だけ置き換える。
// 暗号化とIndexedDBのトランザクションを分け、別のタブで解除・更新された設定を復活させない。
async function upgrade(db: IDBDatabase, key: string, value: unknown) {
  while (legacy(value)) {
    const protectedValue = await protectCredential(key, value);
    await openStored(key, protectedValue);
    const tx = db.transaction('meta', 'readwrite');
    await commitWrites(tx, async () => {
      const meta = tx.objectStore('meta');
      const latest = await request(meta.get(key));
      if (!legacy(latest) || JSON.stringify(latest) !== JSON.stringify(value)) value = latest;
      else {
        meta.put(protectedValue, key);
        value = protectedValue;
      }
    });
  }
  return value;
}

export async function readCredential<T>(db: IDBDatabase, key: string) {
  if (!isCredentialKey(key)) throw unavailable();
  const raw = await request(db.transaction('meta').objectStore('meta').get(key));
  const stored = await upgrade(db, key, raw);
  return { stored, value: (await openStored(key, stored)) as T | undefined };
}

// 保存先の更新中に別タブで解除・再認証されていないか、暗号化したまま確認する。
export function sameCredential(a: unknown, b: unknown) {
  if (!record(a) || !record(b)) return false;
  const left = a.sealedTokens;
  const right = b.sealedTokens;
  if (
    !record(left) ||
    !record(right) ||
    left.version !== 1 ||
    right.version !== 1 ||
    !(left.bytes instanceof ArrayBuffer) ||
    !(right.bytes instanceof ArrayBuffer) ||
    left.bytes.byteLength !== right.bytes.byteLength ||
    JSON.stringify(a) !== JSON.stringify(b)
  )
    return false;
  const bytes = new Uint8Array(right.bytes);
  return new Uint8Array(left.bytes).every((byte, index) => byte === bytes[index]);
}

export async function migrateCredentials(db: IDBDatabase) {
  const meta = db.transaction('meta').objectStore('meta');
  const keys = await request(meta.getAllKeys(IDBKeyRange.bound(prefix, prefix + '\uffff')));
  for (const key of [main, publisher, ...keys]) {
    if (typeof key !== 'string') continue;
    const raw = await request(db.transaction('meta').objectStore('meta').get(key));
    await upgrade(db, key, raw);
  }
  // 旧版の転送用ライブラリが作った控えだけを消す。カードのキャッシュには触れない。
  if (typeof window !== 'undefined') {
    try {
      for (const provider of ['wireclient', 'googledrive', 'dropbox'])
        localStorage.removeItem('remotestorage:' + provider);
    } catch {
      // localStorage が無効な場合も、IndexedDB の保護と閲覧は使える。
    }
  }
}
