import type { Favorite } from './types';

// 保存した画面だけに直前の版と確定したカードを渡す。null は新規作成を確認した単独メモ。
export type LocalEdits = ReadonlyMap<string, { previous: string | null; item: Favorite }>;

// 保存済みのカードを1件でも照合できなければ、呼び出し元で一覧を読み直す。
// 途中までの変更を表示したり、別のタブで削除されたカードを復活させたりしない。
export function applyLocalEdits(posts: Favorite[], edits: LocalEdits) {
  if (!edits.size) return;

  // 新規メモのときだけ、再読み込み時と同じID順に1件挿入する。
  // 更新と混在していたり同じIDが画面に残っていたりする場合は全体を読み直す。
  if (edits.size === 1) {
    const [id, { previous, item }] = edits.entries().next().value!;
    if (previous === null) {
      if (id !== item.id || item.trashedAt || item.deletedAt || posts.some((post) => post.id === id)) return;
      const offset = posts.findIndex((post) => post.id > id);
      const updated = posts.slice();
      updated.splice(offset === -1 ? updated.length : offset, 0, item);
      return updated;
    }
  }

  let remaining = edits.size;
  const updated = posts.slice();
  for (let i = 0; i < posts.length; i++) {
    const post = posts[i];
    const change = edits.get(post.id);
    if (!change) continue;

    const { previous, item } = change;
    if (
      post.updatedAt !== previous ||
      item.id !== post.id ||
      item.trashedAt ||
      item.deletedAt ||
      post.trashedAt ||
      post.deletedAt
    )
      return;
    updated[i] = item;
    remaining--;
  }
  if (!remaining) return updated;
}
