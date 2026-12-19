import { commitWrites, request } from './indexed-db';

// remotestoragejs 2.0.0-beta.10。再接続を起こさず、転送用の複製だけを端末内で調べる。
const root = '/truefav/';
const nodePrefix = 'remotestorage:cache:nodes:';
const connectionKeys = new Set([
  'remotestorage:wireclient',
  'remotestorage:googledrive',
  'remotestorage:dropbox',
  'remotestorage:dropbox:shares',
  'remotestorage:backend',
  'remotestorage:api-keys',
  'remotestorage:discover',
  'remotestorage:authorized-scope',
  'remotestorage:pending-scope',
]);

type CacheNode = { path: string; local?: { itemsMap?: object; body?: unknown }; push?: unknown };

function checkNode(node: CacheNode, path = node?.path) {
  if (!node || typeof path !== 'string' || !path.startsWith(root) || node.path !== path)
    throw new Error('Invalid sync cache entry');
  // beta.10 は文書の local に未送信分、push に応答待ちの版を持つ。changes の確認だけでは足りない。
  // フォルダーの local.itemsMap は送信済みの文書名も残る一覧用の索引。
  const listing = path.endsWith('/') && node.local?.itemsMap && !('body' in node.local);
  if (node.push !== undefined || (node.local !== undefined && !listing)) throw new Error('pending');
}

function localKeys() {
  const keys = Object.keys(localStorage);
  if (keys.some((key) => key.startsWith('remotestorage:cache:changes:' + root))) throw new Error('pending');
  return keys.filter((key) => {
    if (!key.startsWith(nodePrefix + root)) return connectionKeys.has(key);
    const value = localStorage.getItem(key);
    if (value === null) throw new Error('Sync cache changed');
    // rs.js が削除済みのノードを setItem に渡したときは文字列の undefined が残る。
    if (value !== 'undefined') checkNode(JSON.parse(value), key.slice(nodePrefix.length));
    return true;
  });
}

async function inspect(clear: boolean) {
  const name = 'remotestorage';
  if (!(await indexedDB.databases()).some((db) => db.name === name)) return localKeys();

  // 照会後に消えたDBを作り直さない。未知の版・構成では削除を中止する。
  const opening = indexedDB.open(name);
  opening.onupgradeneeded = () => opening.transaction!.abort();
  const db = await request(opening);
  try {
    if (db.version !== 2) throw new Error('Unsupported sync cache version');
    const tx = db.transaction(['nodes', 'changes'], clear ? 'readwrite' : 'readonly');
    const nodes = tx.objectStore('nodes');
    const changes = tx.objectStore('changes');
    if (nodes.keyPath !== 'path' || changes.keyPath !== 'path') throw new Error('Unsupported sync cache');
    let keys: string[] = [];
    await commitWrites(tx, async () => {
      // '/' の次の文字 '0' を含まない範囲が、この接頭辞の全キーに一致する。
      const range = IDBKeyRange.bound(root, '/truefav0', false, true);
      if (await request(changes.count(range))) throw new Error('pending');
      // 添付画像を含むカードが多いときも、一度に全件を取り出さない。
      let page = range;
      for (;;) {
        const batch = await request(nodes.getAll(page, 16));
        for (const node of batch) checkNode(node);
        if (batch.length < 16) break;
        page = IDBKeyRange.bound(batch.at(-1).path, range.upper, true, true);
      }
      keys = localKeys();
      if (clear) nodes.delete(range);
    });
    return keys;
  } finally {
    db.close();
  }
}

export async function checkHandoffCache(): Promise<void> {
  await inspect(false);
}

// 呼び出し側で同期の所有権を確保してから、事前確認後に増えた変更も含めて再検査する。
export async function clearHandoffCache(): Promise<void> {
  const keys = await inspect(true);
  for (const key of keys) localStorage.removeItem(key);
}
