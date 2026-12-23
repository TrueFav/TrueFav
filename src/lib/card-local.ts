// この端末だけで使う表示設定と編集中の下書き。同期・復元用のカードには含めない。
import { bookmarkId } from './bookmark';
import { uiText } from './i18n';
import { commitWrites, request } from './indexed-db';
import { libraryDatabase as db } from './profile-context';
import { getMeta, prefixRange } from './repository-state';
import { savedLinkKey } from './saved-link';
import { linkUsage, openedLink, rankedLinks, rankingKey, rankingUpdated } from './search-ranking';
import type { Favorite } from './types';
import { UserError } from './user-error';
import { safeUrl } from './validation';

// 設定と集計を同じキーで管理し、オフにした後に遅れた記録で復活しないようにする。
export async function searchRanking() {
  const rows = linkUsage(await getMeta(rankingKey));
  return rows && rankedLinks(rows, Date.now());
}

export async function setSearchRanking(enabled: boolean) {
  const tx = (await db()).transaction('meta', 'readwrite');
  await commitWrites(tx, async () => {
    const meta = tx.objectStore('meta');
    if (!enabled) meta.delete(rankingKey);
    else if (!linkUsage(await request(meta.get(rankingKey)))) meta.put([], rankingKey);
  });
  rankingUpdated();
}

export async function recordSearchChoice(input: string) {
  const url = safeUrl(input);
  if (!url) return;
  const key = savedLinkKey(url);
  const ids = [await bookmarkId(url)];
  if (key?.startsWith('x:')) ids.push(key.slice(2));
  const tx = (await db()).transaction(['meta', 'posts'], 'readwrite');
  let changed = false;
  await commitWrites(tx, async () => {
    const meta = tx.objectStore('meta');
    const rows = linkUsage(await request(meta.get(rankingKey)));
    if (!rows) return;
    for (const id of ids) {
      const post = await request<Favorite | undefined>(tx.objectStore('posts').get(id));
      if (
        !post ||
        post.deletedAt ||
        post.trashedAt ||
        post.purged ||
        (post.kind === 'bookmark' && post.file) ||
        safeUrl(post.url) !== url
      )
        continue;
      meta.put(openedLink(rows, id, Date.now()), rankingKey);
      changed = true;
      break;
    }
  });
  if (changed) rankingUpdated();
}

export async function dropSearchChoices(tx: IDBTransaction, ids: ReadonlySet<string>) {
  if (!ids.size) return;
  const meta = tx.objectStore('meta');
  const rows = linkUsage(await request(meta.get(rankingKey)));
  if (!rows?.length) return;
  const keep = rows.filter(({ id }) => !ids.has(id));
  if (keep.length !== rows.length) meta.put(keep, rankingKey);
}

// 一覧のピンはこの端末の表示設定。本文や更新日時に触れず、ゴミ箱から戻した際には維持する。
export const cardPinPrefix = 'library-card-pin:';
type CardPin = { id: string; order: number };
export async function listCardPins(): Promise<string[]> {
  const store = (await db()).transaction('meta').objectStore('meta');
  const rows: CardPin[] = await request(store.getAll(prefixRange(cardPinPrefix)));
  return rows.sort((a, b) => b.order - a.order).map((pin) => pin.id);
}

export async function setCardPin(id: string, pinned: boolean) {
  const tx = (await db()).transaction(['meta', 'posts'], 'readwrite');
  const meta = tx.objectStore('meta');
  await commitWrites(tx, async () => {
    const key = cardPinPrefix + id;
    if (!pinned) {
      meta.delete(key);
      return;
    }
    const post: Favorite | undefined = await request(tx.objectStore('posts').get(id));
    if (!post || post.trashedAt || post.deletedAt)
      throw new UserError(uiText('保存先の投稿が見つかりません。', 'Saved post not found.'));
    // 時計の変更や別タブでの同時操作に左右されないように、同じトランザクションで順番を決める。
    const rows: CardPin[] = await request(meta.getAll(prefixRange(cardPinPrefix)));
    if (rows.some((pin) => pin.id === id)) return;
    const order = rows.reduce((max, pin) => Math.max(max, pin.order), 0) + 1;
    meta.put({ id, order }, key);
  });
}

// 未保存の原稿はカードとは別に扱う。同期キューや検索索引、バックアップに入れない。
export type MemoDraft = { revision: string; memo: string; title?: string; site?: string };
export type DraftTarget = 'new-note' | 'new-link' | `card:${string}`;
export function draftKey(target: DraftTarget) {
  return 'memo-draft:' + target;
}
export function readMemoDraft(target: DraftTarget) {
  return getMeta<MemoDraft>(draftKey(target));
}
export async function changeMemoDraft(target: DraftTarget, expected?: string, next?: MemoDraft) {
  const key = draftKey(target);
  const tx = (await db()).transaction(['meta', 'posts'], 'readwrite');
  await commitWrites(tx, async () => {
    const store = tx.objectStore('meta');
    const current: MemoDraft | undefined = await request(store.get(key));
    // 同じカードを別タブでも編集しているときに、相手の下書きを上書き・削除しない。
    if (current?.revision !== expected) throw Error('Draft changed');
    if (next && target.startsWith('card:')) {
      const item: Favorite | undefined = await request(tx.objectStore('posts').get(target.slice(5)));
      if (!item || item.deletedAt || item.trashedAt) throw Error('Card unavailable');
    }
    if (next) store.put(next, key);
    else store.delete(key);
  });
}

// ゴミ箱にある間は元に戻せるよう残す。完全に削除する場合だけ同じ取引で取り除く。
export function dropCardPreferences(tx: IDBTransaction, id: string) {
  const meta = tx.objectStore('meta');
  meta.delete(draftKey(`card:${id}`));
  meta.delete(cardPinPrefix + id);
}
