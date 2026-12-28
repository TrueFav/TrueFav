import { detailTarget, type CardReference } from './card-detail-target';
import { commitWrites, request } from './indexed-db';
import { inProfile, libraryDatabase } from './profile-context';
import type { Favorite } from './types';

// 詳細を開いた順と、メインの通常一覧の位置1件。タイトル、URL、検索語は残さない。
export const recentCardsKey = 'recent-cards-1';
export const recentLimit = 30;
export const listPositionLimit = 600;
export type ListPosition = CardReference & { top: number; count: number };
type History = { generation: string; entries: CardReference[]; position?: ListPosition };
const recordingChanged = new Set<() => void>();

export function onRecordingChanged(listener: () => void) {
  recordingChanged.add(listener);
  return () => recordingChanged.delete(listener);
}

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
  for (const listener of recordingChanged) listener();
}

// 非表示になる直前の処理が遅れても、停止・消去やゴミ箱への移動より前の位置を戻さない。
export async function saveListPosition(generation: string, position?: ListPosition) {
  if (inProfile()) return;
  const tx = (await libraryDatabase()).transaction(['meta', 'posts'], 'readwrite');
  await commitWrites(tx, async () => {
    const meta = tx.objectStore('meta');
    const current = await history(meta);
    if (!current || current.generation !== generation) return;
    if (position) {
      const { id, savedAt, top, count } = position;
      if (!Number.isFinite(top) || !Number.isSafeInteger(count) || count < 1) return;
      const card = await request<Favorite | undefined>(tx.objectStore('posts').get(id));
      if (!card || !detailTarget([card], position)) return;
      current.position = { id, savedAt, top: Math.round(top), count: Math.min(count, listPositionLimit) };
    } else {
      if (!current.position) return;
      delete current.position;
    }
    meta.put(current, recentCardsKey);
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
  const removePosition = current.position && ids.has(current.position.id);
  if (remaining.length === current.entries.length && !removePosition) return;
  if (removePosition) delete current.position;
  meta.put({ ...current, entries: remaining }, recentCardsKey);
}
