import type { CardReference } from './card-detail-target';
import type { Favorite } from './types';

// 検索・並び替え・ピン留めを適用した順を、詳細を開いた時点で固定する。
// 参照だけを残し、同期中に消えたカードや同じIDで再登録されたカードは飛ばす。
export function cardBrowseOrder(results: readonly CardReference[]) {
  const order = results.map(({ id, savedAt }) => ({ id, savedAt }));
  let snapshot: readonly Favorite[] | undefined;
  let live: typeof order = [];
  return (current: CardReference, cards: readonly Favorite[]) => {
    if (cards !== snapshot) {
      const versions = new Map<string, string>();
      for (const card of cards) {
        if (!card.deletedAt && !card.trashedAt && !card.purged) versions.set(card.id, card.savedAt);
      }
      live = order.filter((ref) => versions.get(ref.id) === ref.savedAt);
      snapshot = cards;
    }
    const at = live.findIndex((ref) => ref.id === current.id && ref.savedAt === current.savedAt);
    if (at < 0 || live.length < 2) return;
    return {
      previous: live[at - 1],
      next: live[at + 1],
      position: at + 1,
      total: live.length,
    };
  };
}

export function swipeDirection(x: number, y: number, ms: number) {
  if (ms > 650 || Math.abs(x) < 64 || Math.abs(x) < Math.abs(y) * 2) return;
  return x < 0 ? 'next' : 'previous';
}
