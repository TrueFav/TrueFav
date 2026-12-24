import { commitWrites, request } from './indexed-db';
import { libraryDatabase } from './profile-context';
import type { Favorite, NoteLink } from './types';

export const memoRevisionPrefix = 'memo-revisions:';
export const maxMemoRevisions = 20;
const maxCharacters = 200_000;
type Target = Pick<Favorite, 'id' | 'savedAt'>;
type Previous = { memo?: string; updatedAt: string; noteLinks?: NoteLink[] };
export type MemoRevision = Previous & { memo: string };
type Record = { savedAt: string; versions: MemoRevision[] };

// 履歴はプロファイル内の meta だけに置く。同期・書き出し用のカードに付加しない。
// 以前のURLを保存し直しても前のカードのメモを開かないよう、保存日時も照合する。
async function read(tx: IDBTransaction, post: Target) {
  const record = await request<Record | undefined>(tx.objectStore('meta').get(memoRevisionPrefix + post.id));
  return record?.savedAt === post.savedAt ? record.versions : [];
}

// メモの変更と同じ取引で置き換え前の本文を退避する。空欄やタグだけの変更は数えない。
export async function rememberMemo(tx: IDBTransaction, post: Favorite, previous: Previous) {
  if (!previous.memo || post.memo === previous.memo || post.deletedAt) return;
  const { memo, updatedAt, noteLinks } = previous;
  const versions: MemoRevision[] = [{ memo, updatedAt, ...(noteLinks?.length && { noteLinks }) }];
  let length = memo.length;
  for (const prior of await read(tx, post)) {
    length += prior.memo.length;
    if (versions.length === maxMemoRevisions || length > maxCharacters) break;
    versions.push(prior);
  }
  tx.objectStore('meta').put({ savedAt: post.savedAt, versions }, memoRevisionPrefix + post.id);
}

export async function memoRevisions(post: Target) {
  const tx = (await libraryDatabase()).transaction(['posts', 'meta']);
  const saved = await request<Favorite | undefined>(tx.objectStore('posts').get(post.id));
  if (!saved || saved.savedAt !== post.savedAt || saved.trashedAt || saved.deletedAt) return [];
  return read(tx, saved);
}

// 比較中に消去した版や、別端末の変更前の比較結果をそのまま編集欄には戻さない。
export async function canRestoreRevision(post: Favorite, version: MemoRevision) {
  const tx = (await libraryDatabase()).transaction(['posts', 'meta']);
  const saved = await request<Favorite | undefined>(tx.objectStore('posts').get(post.id));
  if (
    !saved ||
    saved.savedAt !== post.savedAt ||
    saved.updatedAt !== post.updatedAt ||
    saved.trashedAt ||
    saved.deletedAt ||
    saved.purged
  )
    return false;
  const versions = await read(tx, saved);
  return versions.some(
    (prior) =>
      prior.updatedAt === version.updatedAt &&
      prior.memo === version.memo &&
      JSON.stringify(prior.noteLinks) === JSON.stringify(version.noteLinks),
  );
}

// 履歴を確認中に別の画面が追加した版まで消さない。
export async function clearMemoRevisions(post: Target, versions: readonly MemoRevision[]) {
  const tx = (await libraryDatabase()).transaction('meta', 'readwrite');
  let cleared = false;
  await commitWrites(tx, async () => {
    const current = await read(tx, post);
    if (!current.length || JSON.stringify(current) !== JSON.stringify(versions)) return;
    tx.objectStore('meta').delete(memoRevisionPrefix + post.id);
    cleared = true;
  });
  return cleared;
}

// 復元後に追記しても、改題前の名前が同じ別メモを指さないよう、同じ参照は履歴側のIDを優先する。
// プレビューと保存時の照合は後のIDを採用し、本文から除いた参照は保存時に落とす。
export function useRevisionLinks(post: Favorite, revision?: MemoRevision) {
  if (revision?.noteLinks?.length) post.noteLinks = [...(post.noteLinks ?? []), ...revision.noteLinks];
}

// 比較中のリンク情報を元のカードに書き戻さない。選んだ版だけをプレビューと保存で共用する。
export function revisionPreview(post: Favorite | undefined, memo: string, revision?: MemoRevision) {
  if (!post || !revision) return post;
  const preview = { ...post, memo };
  useRevisionLinks(preview, revision);
  return preview;
}
