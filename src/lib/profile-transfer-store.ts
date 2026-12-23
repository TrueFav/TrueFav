import { articleDigest, unpack } from './article-search';
import { articleVersionKey, readBackupArticle, restoreArticle, supportsArticle } from './article-store';
import { libraryRow } from './attachment-summary';
import type { RestoreEntry } from './backup-store';
import { draftKey } from './card-local';
import { commitWrites, request } from './indexed-db';
import { localFileUrl } from './library-record';
import { otherSavedLink, prepareSavedLink } from './saved-link-index';
import { saveLocalChange } from './sync-queue';
import { trashIfUnchanged } from './trash-store';
import type { Favorite } from './types';

// 一覧表示用のカードには添付画像がない。必ず選択した版を本文とともに読み直す。
// メモの下書き、端末ファイルの参照権限、同期アカウントの情報は別の一覧に渡さない。
async function readEntry(tx: IDBTransaction, post: Favorite): Promise<RestoreEntry | undefined> {
  if (post.deletedAt || post.trashedAt || post.purged) return;
  if (post.kind === 'bookmark' && (post.file || post.url.startsWith(localFileUrl))) return;
  const meta = tx.objectStore('meta');
  if (await request(meta.getKey(draftKey(`card:${post.id}`)))) return;
  if (!supportsArticle(post)) return { post };
  const { version, index, body } = await readBackupArticle(meta, post.id);
  if (!version) return !index && body === undefined ? { post } : undefined;
  if (version.id !== post.id || !Number.isFinite(Date.parse(version.updatedAt))) return;
  const { updatedAt, digest } = version;
  if (digest === null)
    return !index && body === undefined ? { post, article: { updatedAt, item: null } } : undefined;
  if (!index || index.id !== post.id || body === undefined) return;
  return { post, article: { updatedAt, item: { index, body, digest } } };
}

export async function transferEntries(db: IDBDatabase, selection: readonly Favorite[]) {
  const tx = db.transaction(['posts', 'meta']);
  const posts = tx.objectStore('posts');
  const rows = await Promise.all(
    selection.map(async (shown) => {
      const card = await request<Favorite | undefined>(posts.get(shown.id));
      if (!card || JSON.stringify(libraryRow(card)) !== JSON.stringify(libraryRow(shown))) return;
      return readEntry(tx, card);
    }),
  );
  const entries = [];
  for (const row of rows) {
    if (!row) continue;
    const item = row.article?.item;
    if (item) {
      const text = await unpack(item.body);
      if (
        text.length !== item.index.length ||
        (await articleDigest(text, item.index.truncated)) !== item.digest
      )
        throw new Error('Invalid source article');
    }
    entries.push({ ...row, link: await prepareSavedLink(row.post.url) });
  }
  return entries;
}

// 既存データはゴミ箱・削除記録を含めて上書きしない。URLの別表記も通常の保存と同じ基準で照合。
export async function addCopies(
  db: IDBDatabase,
  entries: Awaited<ReturnType<typeof transferEntries>>,
  check: () => void,
) {
  const added = new Map<string, RestoreEntry>();
  if (!entries.length) return added;
  const tx = db.transaction(['posts', 'pending', 'meta'], 'readwrite', { durability: 'strict' });
  const posts = tx.objectStore('posts');
  const meta = tx.objectStore('meta');
  await commitWrites(tx, async () => {
    for (const { post, article, link } of entries) {
      const { id } = post;
      const [saved, version, draft] = await Promise.all([
        request(posts.getKey(id)),
        request(meta.getKey(articleVersionKey(id))),
        request(meta.getKey(draftKey(`card:${id}`))),
      ]);
      if (saved || version || draft || (await otherSavedLink(tx, id, link))) continue;
      check();
      saveLocalChange(tx, post);
      if (article) restoreArticle(tx, id, article.updatedAt, article.item);
      added.set(id, { post, article });
    }
    check();
  });
  return added;
}

// 記事本文はカードとは別の版を持つ。通信中に変わる照合先や送信済みの印は比較しない。
async function matches(tx: IDBTransaction, card: Favorite, expected: RestoreEntry) {
  if (JSON.stringify(card) !== JSON.stringify(expected.post)) return false;
  const actual = await readEntry(tx, card);
  if (!actual || actual.article?.updatedAt !== expected.article?.updatedAt) return false;
  const a = actual.article?.item;
  const b = expected.article?.item;
  if (!a || !b) return a === b;
  if (a.digest !== b.digest || JSON.stringify(a.index) !== JSON.stringify(b.index)) return false;
  const body = b.body;
  if (typeof a.body === 'string' || typeof body === 'string') return a.body === body;
  return a.body.length === body.length && a.body.every((v, i) => v === body[i]);
}

export async function verifyCopies(db: IDBDatabase, added: ReadonlyMap<string, RestoreEntry>) {
  const tx = db.transaction(['posts', 'meta']);
  for (const [id, expected] of added) {
    const card = await request<Favorite | undefined>(tx.objectStore('posts').get(id));
    if (!card || !(await matches(tx, card, expected))) throw new Error('Unverified copy');
  }
}

export function trashCopiedCards(added: ReadonlyMap<string, RestoreEntry>, check: () => void) {
  return trashIfUnchanged([...added.keys()], async (tx, card) => {
    const unchanged = await matches(tx, card, added.get(card.id)!);
    check();
    return unchanged;
  });
}
