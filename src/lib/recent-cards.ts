import { detailTarget, type CardReference } from './card-detail-target';
import { commitWrites, request } from './indexed-db';
import { libraryDatabase } from './profile-context';
import type { Favorite } from './types';

// 詳細を開いた順だけを端末・プロファイル内に記録。タイトル、URL、検索語は残さない。
export const recentCardsKey = 'recent-cards-1';
export const recentLimit = 30;
type History = { generation: string; entries: CardReference[] };

async function history(meta: IDBObjectStore) {
  const value = await request<History | undefined>(meta.get(recentCardsKey));
  if (typeof value?.generation !== 'string' || !Array.isArray(value.entries)) return;
  return value;
}

export async function recentCards() {
  const db = await libraryDatabase();
  return history(db.transaction('meta').objectStore('meta'));
}

// 記録の停止で履歴も消す。消去中に始まっていた古い書き込みは世代が合わないため無効。
export async function changeRecentCards(action: 'start' | 'stop' | 'clear') {
  const tx = (await libraryDatabase()).transaction('meta', 'readwrite');
  await commitWrites(tx, async () => {
    const meta = tx.objectStore('meta');
    if (action === 'stop') {
      meta.delete(recentCardsKey);
      return;
    }
    const current = await history(meta);
    // 別のタブで止めた後の消去では再開せず、二重に開始しても履歴を初期化しない。
    if (action === 'clear' && !current) return;
    if (action === 'start' && current) return;
    meta.put({ generation: crypto.randomUUID(), entries: [] }, recentCardsKey);
  });
}

export async function recordRecentCard({ id, savedAt }: CardReference) {
  const db = await libraryDatabase();
  // 初期オフ。読み取りだけで判断し、無効な間は保護プロファイルの再暗号化を起動しない。
  const before = await history(db.transaction('meta').objectStore('meta'));
  if (!before) return;
  const tx = db.transaction(['meta', 'posts'], 'readwrite');
  await commitWrites(tx, async () => {
    const meta = tx.objectStore('meta');
    const current = await history(meta);
    if (current?.generation !== before.generation) return;
    // A → B → A と連続した場合、先頭の照合は B の書き込み後に行う。
    if (current.entries[0]?.id === id && current.entries[0].savedAt === savedAt) return;
    const card = await request<Favorite | undefined>(tx.objectStore('posts').get(id));
    if (!card || !detailTarget([card], { id, savedAt })) return;
    const rest = current.entries.filter((row) => row.id !== id);
    current.entries = [{ id, savedAt }, ...rest.slice(0, recentLimit - 1)];
    meta.put(current, recentCardsKey);
  });
}

export async function dropRecentCards(meta: IDBObjectStore, ids: ReadonlySet<string>) {
  if (!ids.size) return;
  const current = await history(meta);
  if (!current) return;
  const remaining = current.entries.filter((row) => !ids.has(row.id));
  if (remaining.length !== current.entries.length)
    meta.put({ ...current, entries: remaining }, recentCardsKey);
}
