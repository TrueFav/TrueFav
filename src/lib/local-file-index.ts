import { cacheTarget, readFileCache, type FileCache } from './file-cache';
import { request } from './indexed-db';
import { sameFileInfo } from './local-files';
import { scanRecords } from './record-scan';
import type { Bookmark, Favorite } from './types';

const filePrefix = 'local-file:';
export const localFileKey = (id: string) => filePrefix + id;
const digestPrefix = 'local-file-digest:';
const initialized = 'local-file-digests-ready';
type FileDigest = { id: string; sha256?: string };

const cacheKey = (id: string) => 'file-cache:' + id;
const cacheDigestPrefix = 'file-cache-digest:';
type CacheDigest = { id: string; sha256: string; target: string; savedAt: string };

export function putFileCache(tx: IDBTransaction, post: Bookmark, target: string, cache: FileCache) {
  const meta = tx.objectStore('meta');
  const digest: CacheDigest = { id: post.id, sha256: cache.sha256, target, savedAt: post.savedAt };
  meta.put(cache, cacheKey(post.id));
  meta.put(digest, cacheDigestPrefix + post.id);
}

function matchesTarget(post: Bookmark, digest: CacheDigest) {
  return digest.id === post.id && digest.savedAt === post.savedAt && cacheTarget(post) === digest.target;
}

export async function getFileCache(tx: IDBTransaction, post: Bookmark) {
  const meta = tx.objectStore('meta');
  const digest = await request<CacheDigest | undefined>(meta.get(cacheDigestPrefix + post.id));
  if (!digest || !matchesTarget(post, digest)) return;
  const cache = await request<FileCache | undefined>(meta.get(cacheKey(post.id)));
  if (cache && cache.sha256 === digest.sha256) return readFileCache(cache);
}

export function dropFileCache(tx: IDBTransaction, id: string) {
  const meta = tx.objectStore('meta');
  meta.delete(cacheKey(id));
  meta.delete(cacheDigestPrefix + id);
}

// リンク先が変わったときは、前のファイルの検索結果や画像を新しいリンクに引き継がない。
export function indexFileCard(tx: IDBTransaction, card: Favorite, old?: Favorite) {
  if (card.kind !== 'bookmark' || card.deletedAt) return;
  if (
    old?.kind === 'bookmark' &&
    (old.url !== card.url ||
      old.savedAt !== card.savedAt ||
      old.fileCloudUrl !== card.fileCloudUrl ||
      (old.file && (!card.file || !sameFileInfo(old.file, card.file))))
  )
    dropFileCache(tx, card.id);

  if (card.file?.sha256)
    tx.objectStore('meta').put({ id: card.id, sha256: card.file.sha256 }, digestPrefix + card.id);
}

export function dropLocalFile(tx: IDBTransaction, id: string) {
  const meta = tx.objectStore('meta');
  meta.delete(localFileKey(id));
  meta.delete(digestPrefix + id);
  dropFileCache(tx, id);
}

const prefixRange = (prefix: string) => IDBKeyRange.bound(prefix, prefix + '\uffff');

async function fileDigests(tx: IDBTransaction) {
  const meta = tx.objectStore('meta');
  const [entries, keys] = await Promise.all([
    request<FileDigest[]>(meta.getAll(prefixRange(digestPrefix))),
    request(meta.getAllKeys(prefixRange(filePrefix))),
  ]);

  // 初回の移行後も、開いたままの旧版タブは索引なしでファイルを保存できる。
  // ファイル本体を取り出さず、索引にないキーだけカードの情報から補う。
  const known = new Set(entries.map((entry) => entry?.id));
  for (const key of keys) {
    const id = String(key).slice(filePrefix.length);
    if (known.has(id)) continue;
    const card = await request<Favorite | undefined>(tx.objectStore('posts').get(id));
    if (card?.kind !== 'bookmark' || !card.file || card.deletedAt) continue;

    const entry = { id, sha256: card.file.sha256 };
    meta.put(entry, digestPrefix + id);
    entries.push(entry);
  }
  return entries;
}

// 見つかったカードだけを読む。サムネイル、検索用ビット列、旧版のファイルは読み込まない。
export async function matchingFile(tx: IDBTransaction, sha256: string): Promise<Bookmark | undefined> {
  const meta = tx.objectStore('meta');
  const posts = tx.objectStore('posts');
  if (!(await request(meta.get(initialized)))) {
    await scanRecords(posts, (card) => indexFileCard(tx, card));
    meta.put(true, initialized);
  }

  const cached = await request<CacheDigest[]>(meta.getAll(prefixRange(cacheDigestPrefix)));
  const legacy = await fileDigests(tx);
  let trashed: Bookmark | undefined;
  const entries: (CacheDigest | FileDigest)[] = [...cached, ...legacy];
  for (const entry of entries) {
    if (entry?.sha256 !== sha256) continue;
    const card = await request<Favorite | undefined>(posts.get(entry.id));
    if (card?.kind !== 'bookmark' || card.deletedAt) continue;
    if ('target' in entry) {
      if (!matchesTarget(card, entry)) continue;
    } else if (!card.file || (card.file.sha256 && card.file.sha256 !== sha256)) continue;

    if (!card.trashedAt) return card;
    trashed = card;
  }
  return trashed;
}
