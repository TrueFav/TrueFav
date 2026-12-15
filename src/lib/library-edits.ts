import type { Favorite } from './types';

// タグやメモを保存した画面だけに、保存直前の版と確定したカードを渡す。
export type LocalEdits = ReadonlyMap<string, { previous: string; item: Favorite }>;

// 保存済みのカードを1件でも照合できなければ、呼び出し元で一覧を読み直す。
// 途中までの変更を表示したり、別のタブで削除されたカードを復活させたりしない。
export function applyLocalEdits(posts: Favorite[], edits: LocalEdits) {
  if (!edits.size) return;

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
