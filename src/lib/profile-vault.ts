import { IDBFactory as MemoryFactory, IDBKeyRange as MemoryRange } from 'fake-indexeddb';
import { bindVault } from './profile-commits';
import { savedLinkReady } from './saved-link-index';
import { UserError } from './user-error';
import { uiText } from './i18n';

export { awaitVault, persistVault } from './profile-commits';
import { base64, binary, seal, unseal, type ProfileKey, type Sealed } from './profile-crypto';
export { deriveProfileKey, profileSalt, openProfile, sealProfile, type ProfileKey } from './profile-crypto';

// 通常の配列も必ず型を付けて包む。メモや任意のプロパティが型情報と衝突しない。
async function serialize(value: unknown) {
  const blobs: { blob: Blob; wire: unknown[] }[] = [];
  function encode(v: unknown): unknown {
    if (v === null || typeof v === 'string' || typeof v === 'boolean' || Number.isFinite(v)) return v;
    if (v === undefined) return ['undefined'];
    if (Array.isArray(v)) return ['array', v.map(encode)];
    if (v instanceof Uint8Array) return ['u8', base64(v)];
    if (v instanceof Uint32Array)
      return ['u32', base64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength))];
    if (v instanceof ArrayBuffer) return ['buffer', base64(new Uint8Array(v))];
    if (v instanceof Date) return ['date', v.toISOString()];
    if (v instanceof Blob) {
      const wire = v instanceof File ? ['file', '', v.type, v.name, v.lastModified] : ['blob', '', v.type];
      blobs.push({ blob: v, wire });
      return wire;
    }
    if (typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype)
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encode(x)]));
    // 端末ファイルのハンドルなど、復元できない値を空オブジェクトに変えてしまわない。
    throw new UserError(
      uiText(
        '暗号化して保存できないデータがあります。',
        'Some data cannot be saved in this encrypted profile.',
      ),
    );
  }
  const wire = encode(value);
  for (const item of blobs) item.wire[1] = base64(new Uint8Array(await item.blob.arrayBuffer()));
  return JSON.stringify(wire);
}

function deserialize(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  if (!Array.isArray(value))
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, deserialize(v)]));
  const [kind, data, type, name, lastModified] = value;
  switch (kind) {
    case 'undefined':
      return undefined;
    case 'array':
      return data.map(deserialize);
    case 'date':
      return new Date(data);
    case 'u8':
      return binary(data);
    case 'u32':
      return new Uint32Array(binary(data).buffer);
    case 'buffer':
      return binary(data).buffer;
    case 'blob':
      return new Blob([binary(data)], { type });
    case 'file':
      return new File([binary(data)], name, { type, lastModified });
    default:
      throw new Error('Unknown vault value');
  }
}

interface Snapshot {
  posts: unknown[];
  pending: unknown[];
  meta: unknown[];
  keys: IDBValidKey[];
}

function snapshot(db: IDBDatabase): Promise<Snapshot> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['posts', 'pending', 'meta']);
    const posts = tx.objectStore('posts').getAll();
    const pending = tx.objectStore('pending').getAll();
    const meta = tx.objectStore('meta').getAll();
    const keys = tx.objectStore('meta').getAllKeys();
    tx.onabort = () => reject(tx.error ?? new Error('Vault read aborted'));
    tx.oncomplete = () =>
      resolve({ posts: posts.result, pending: pending.result, meta: meta.result, keys: keys.result });
  });
}

function connect(factory: IDBFactory, name: string, init: (db: IDBDatabase) => void) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = factory.open(name, 1);
    req.onupgradeneeded = () => {
      try {
        init(req.result);
      } catch (error) {
        req.transaction!.abort();
        reject(error);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

interface Revision extends Sealed {
  revision: string;
}

// 全ストアをまとめて1世代にする。照合と置換は同じ書込トランザクションで行う。
async function storage(id: string, write?: { previous?: string; next: Revision }) {
  const db = await connect(indexedDB, 'truefav-profile-vaults', (d) => d.createObjectStore('vaults'));
  try {
    return await new Promise<Revision | undefined>((resolve, reject) => {
      const tx = db.transaction('vaults', write ? 'readwrite' : 'readonly', { durability: 'strict' });
      const store = tx.objectStore('vaults');
      const req = store.get(id);
      let reason: unknown;
      tx.onabort = () => reject(reason ?? tx.error ?? new Error('Vault transaction aborted'));
      tx.oncomplete = () => resolve(req.result);
      if (write)
        req.onsuccess = () => {
          try {
            const current = req.result as Revision | undefined;
            if (
              current === undefined
                ? write.previous !== undefined
                : !current?.revision || current.revision !== write.previous
            )
              throw new UserError(
                uiText(
                  '別の画面で変更されたため保存できません。開き直してください。',
                  'This profile changed elsewhere. Reopen it before saving.',
                ),
              );
            store.put(write.next, id);
          } catch (error) {
            reason = error;
            tx.abort();
          }
        };
    });
  } finally {
    db.close();
  }
}

// ブラウザのIDBKeyRangeはメモリ実装とは別のクラス。メモリ側で使う範囲だけを変換する。
function memoryRange(query: unknown) {
  if (typeof IDBKeyRange === 'undefined' || !(query instanceof IDBKeyRange)) return query;
  const { lower, upper, lowerOpen, upperOpen } = query;
  if (upper === undefined) return MemoryRange.lowerBound(lower, lowerOpen);
  if (lower === undefined) return MemoryRange.upperBound(upper, upperOpen);
  return MemoryRange.bound(lower, upper, lowerOpen, upperOpen);
}

function bindTransactions(db: IDBDatabase, save: () => Promise<void>) {
  const track = bindVault(db, save);
  const transaction = db.transaction.bind(db);
  db.transaction = (...args) => {
    const tx = transaction(...args);
    track(tx);
    if (typeof IDBKeyRange === 'undefined' || IDBKeyRange === MemoryRange) return tx;
    const getStore = tx.objectStore.bind(tx);
    const adapted = new Set<string>();
    tx.objectStore = (name) => {
      const store = getStore(name);
      if (adapted.has(name)) return store;
      adapted.add(name);
      for (const method of [
        'get',
        'getKey',
        'getAll',
        'getAllKeys',
        'delete',
        'count',
        'openCursor',
        'openKeyCursor',
      ] as const) {
        const original = store[method];
        Object.defineProperty(store, method, {
          value: (...query: unknown[]) => {
            if (query.length) query[0] = memoryRange(query[0]);
            return Reflect.apply(original, store, query);
          },
        });
      }
      return store;
    };
    return tx;
  };
}

export async function openVault(id: string, key: ProfileKey): Promise<IDBDatabase> {
  if (!id) throw new Error('Invalid profile');
  const current = await storage(id);
  const context = (revision: string) => 'truefav:local:1:' + JSON.stringify([id, revision]);
  let previous = current?.revision;
  let rows: Snapshot | undefined;
  if (current !== undefined) {
    if (!previous) throw new Error('Invalid vault revision');
    const text = await unseal(key, context(previous), current);
    rows = deserialize(JSON.parse(text)) as Snapshot;
    if (!rows || rows.meta.length !== rows.keys.length) throw new Error('Invalid vault snapshot');
  }

  // 新しいメモリ実装を開くたびに作り、他の画面や通常の保存領域とは共有しない。
  const db = await connect(new MemoryFactory(), 'profile', (d) => {
    const posts = d.createObjectStore('posts', { keyPath: 'id' });
    const pending = d.createObjectStore('pending', { keyPath: 'id' });
    const meta = d.createObjectStore('meta');
    if (!rows) {
      meta.put(true, savedLinkReady);
      return;
    }
    for (const post of rows.posts) posts.add(post);
    for (const change of rows.pending) pending.add(change);
    rows.meta.forEach((value, index) => meta.add(value, rows!.keys[index]));
  });
  rows = undefined;
  bindTransactions(db, async () => {
    const text = await serialize(await snapshot(db));
    const revision = crypto.randomUUID();
    const next = { revision, ...(await seal(key, context(revision), text)) };
    await storage(id, { previous, next });
    previous = revision;
  });
  return db;
}
