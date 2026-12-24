import type { Favorite } from './types';

export type CardReference = Pick<Favorite, 'id' | 'savedAt'>;

// 同じURLを保存し直したときも、古い候補や履歴で別のカードを開かない。
export function detailTarget(posts: readonly Favorite[], target: CardReference) {
  return posts.find(
    (item) =>
      item.id === target.id &&
      item.savedAt === target.savedAt &&
      !item.trashedAt &&
      !item.deletedAt &&
      !item.purged,
  );
}
