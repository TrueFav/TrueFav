import type { PreparedArticle } from './article-search';
import { articleVersionKey, readBackupArticle, restoreArticle, supportsArticle } from './article-store';
import { commitWrites, request } from './indexed-db';
import { localFileUrl } from './library-record';
import { indexFileCard } from './local-file-index';
import { isNoteUrl } from './note';
import { libraryDatabase as db } from './profile-context';
import { indexSavedLink } from './saved-link-index';
import type { Favorite } from './types';

// カードと記事本文は同じトランザクションで読む。meta には認証情報や接続先の状態、
// 端末設定も含まれるため、バックアップでは必要なキーだけを指定する。
export type BackupProjection = { project: (post: Favorite) => Favorite | undefined; articles: boolean };

export async function readBackupBatch(after?: string | IDBKeyRange, projection?: BackupProjection) {
  const limit = 32;
  const tx = (await db()).transaction(['posts', 'meta']);
  const store = tx.objectStore('meta');
  // 共有プレビューは IDBKeyRange.only で1件だけ指定。ほかのカードや記事は読み込まない。
  const range = typeof after === 'string' ? IDBKeyRange.lowerBound(after, true) : after;
  const posts: Favorite[] = await request(tx.objectStore('posts').getAll(range, limit));

  // 本文を読む前に共有対象を絞る。次の読み取り位置は絞り込み前の末尾から決める。
  const live = posts.filter((p) => !p.deletedAt && !p.trashedAt);
  const selected = projection ? live.map(projection.project).filter((p) => p !== undefined) : live;

  const entries = await Promise.all(
    selected.map(async (post) => {
      if (
        post.kind !== 'bookmark' ||
        post.url.startsWith(localFileUrl) ||
        isNoteUrl(post.url) ||
        projection?.articles === false
      )
        return { post };
      return { post, ...(await readBackupArticle(store, post.id)) };
    }),
  );

  return { entries, after: posts.length === limit ? posts.at(-1)!.id : undefined };
}

export type RestoreEntry = {
  post: Favorite;
  article?: { updatedAt: string; item: PreparedArticle | null };
};

// 読み込み側でID昇順・重複なしを確認した最大32件。既存の添付画像を読み直さずに照合する。
async function existingRestoreIds(posts: IDBObjectStore, entries: RestoreEntry[]) {
  const range = IDBKeyRange.bound(entries[0].post.id, entries.at(-1)!.post.id);
  const keys = await request(posts.getAllKeys(range, entries.length + 1));
  if (keys.length <= entries.length) return new Set(keys);

  // 移行先だけにあるカードが多いと範囲の末尾が欠ける。対象のIDだけを同じトランザクション内で照会する。
  return new Set(await Promise.all(entries.map(({ post }) => request(posts.getKey(post.id)))));
}

// 検証とハッシュ計算は呼び出し前に済ませる。既存データや他端末から届いた削除記録は
// 書き込みトランザクションの中で確認し、復元で上書きしない。
export async function restoreBatch(entries: RestoreEntry[]) {
  if (!entries.length) return { imported: 0, restored: 0, skipped: 0 };
  const tx = (await db()).transaction(['posts', 'pending', 'meta'], 'readwrite');
  const posts = tx.objectStore('posts'),
    meta = tx.objectStore('meta');
  let imported = 0,
    restored = 0,
    skipped = 0;

  await commitWrites(tx, async () => {
    const [existing, versions] = await Promise.all([
      existingRestoreIds(posts, entries),
      Promise.all(
        entries.map(({ post, article }) => article && request(meta.getKey(articleVersionKey(post.id)))),
      ),
    ]);
    for (const [i, { post, article }] of entries.entries()) {
      const { id } = post;
      const old = existing.has(id);
      if (post.deletedAt || post.trashedAt) {
        skipped++;
        continue;
      }

      if (!old) {
        posts.add(post);
        indexSavedLink(tx, post);
        indexFileCard(tx, post);
        tx.objectStore('pending').put({ id, updatedAt: post.updatedAt });
        imported++;
      }

      // 既存のカードにも本文だけ補える。ただし本文の削除記録があれば復活させない。
      if (article && supportsArticle(post) && (!old || article.item) && versions[i] === undefined) {
        // 既存のカードに本文を補う場合だけ、ゴミ箱や削除済みでないことを本体で確認する。
        if (old) {
          const saved: Favorite | undefined = await request(posts.get(id));
          if (!saved || saved.deletedAt || saved.trashedAt) {
            skipped++;
            continue;
          }
        }
        restoreArticle(tx, id, article.updatedAt, article.item);
        if (article.item) restored++;
      } else if (old) skipped++;
    }
  });

  return { imported, restored, skipped };
}
