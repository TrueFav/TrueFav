// この端末だけで使う表示設定と編集中の下書き。同期・復元用のカードには含めない。
import { bookmarkId } from './bookmark';
import { dropCardPin } from './pins';
import { commitWrites, request } from './indexed-db';
import { inProfile, libraryDatabase as db } from './profile-context';
import { memoRevisionPrefix } from './memo-revisions';
import { readingCopyKey } from './reading-copy';
import { dropRecentCards } from './recent-cards';
import { deleteDraft } from './memo-drafts';
import { getMeta } from './repository-state';
import { savedLinkKey } from './saved-link';
import { linkUsage, openedLink, rankedLinks, rankingKey, rankingUpdated } from './search-ranking';
import type { Favorite } from './types';
import { safeUrl } from './validation';

// 設定と集計を同じキーで管理し、オフにした後に遅れた記録で復活しないようにする。
export async function searchRanking() {
  const rows = linkUsage(await getMeta(rankingKey));
  return rows && rankedLinks(rows, Date.now());
}

// 入力前は頻度・ピン順でなく最後に使った順。記録とカードを同じ時点で照合し、
// 記録がないときは一覧を一切読まない。画像付きカードも一度に全件展開しない。
export async function recentSearchChoices(accept: (post: Favorite) => boolean) {
  const limit = 5;
  const items: Favorite[] = [];
  if (inProfile()) return items;
  const tx = (await db()).transaction(['meta', 'posts']);
  const rows = linkUsage(await request(tx.objectStore('meta').get(rankingKey)));
  if (!rows?.length) return items;
  const ids = [...new Set(rows.sort((a, b) => b.last - a.last).map((row) => row.id))];
  const store = tx.objectStore('posts');
  for (let i = 0; i < ids.length && items.length < limit; i += limit) {
    const batch = ids.slice(i, i + limit);
    const posts = await Promise.all(batch.map((id) => request<Favorite | undefined>(store.get(id))));
    for (const post of posts) {
      if (post && accept(post)) items.push(post);
      if (items.length === limit) break;
    }
  }
  return items;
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
  if (inProfile()) return;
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
  await dropRecentCards(meta, ids);
  const rows = linkUsage(await request(meta.get(rankingKey)));
  if (!rows?.length) return;
  const keep = rows.filter(({ id }) => !ids.has(id));
  if (keep.length !== rows.length) meta.put(keep, rankingKey);
}

export { cardPinPrefix, listCardPins, setCardPin } from './pins';

// 未保存の原稿はカードとは別に扱う。同期キューや検索索引、バックアップに入れない。
export { changeMemoDraft, readMemoDraft, draftKey, type DraftTarget, type MemoDraft } from './memo-drafts';

// ゴミ箱にある間は元に戻せるよう残す。完全に削除する場合だけ同じ取引で取り除く。
export function dropCardPreferences(tx: IDBTransaction, id: string) {
  const meta = tx.objectStore('meta');
  deleteDraft(meta, `card:${id}`);
  meta.delete(memoRevisionPrefix + id);
  meta.delete(readingCopyKey(id));
  return dropCardPin(tx, id);
}
