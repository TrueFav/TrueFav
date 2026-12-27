import { request } from './indexed-db';
import type { SavedSearch } from './library-shortcuts';
import { libraryShortcutsKey } from './pins';
import { getMeta } from './repository-state';

// 検索語は既存の保存場所だけに置く。別のキーにはIDと時刻のみ残し、削除も伝える。
export type SearchStamp = { id: string; at: number };
export const searchHistoryKey = 'truefav-search-revisions-v1';
export const searchConsentKey = 'truefav-sync-saved-searches-v1';

export async function searchSyncEnabled(meta?: IDBObjectStore) {
  return (meta ? await request(meta.get(searchConsentKey)) : await getMeta(searchConsentKey)) === true;
}

// 既存の検索も、初めて許可した時点で最も古い版として記録する。
// いったんオフにして編集・削除したとき、再接続後に古い検索を復活させない。
export async function enableSearchSync(meta: IDBObjectStore) {
  const rows = await request<{ searches: SavedSearch[] } | undefined>(meta.get(libraryShortcutsKey));
  const stamps = await readSearchStamps(meta);
  for (const { id } of rows?.searches ?? []) {
    if (typeof id !== 'string' || !id.trim() || id.length > 256) throw Error('Invalid search id');
    if (!stamps.has(id)) stamps.set(id, 1);
  }
  if (stamps.size)
    meta.put(
      [...stamps].map(([id, at]) => ({ id, at })),
      searchHistoryKey,
    );
  meta.put(true, searchConsentKey);
}

export async function readSearchStamps(meta: IDBObjectStore) {
  const rows = await request<SearchStamp[] | undefined>(meta.get(searchHistoryKey));
  const map = new Map<string, number>();
  for (const { id, at } of rows ?? []) {
    if (!id || map.has(id) || !Number.isSafeInteger(at) || at < 1) throw Error('Invalid search history');
    map.set(id, at);
  }
  return map;
}

export async function recordSearchEdits(
  meta: IDBObjectStore,
  before: SavedSearch[],
  after: SavedSearch[],
  imported = false,
) {
  const enabled = await searchSyncEnabled(meta);
  const stamps = await readSearchStamps(meta);
  if (!enabled && !stamps.size) return false;
  const a = new Map(before.map((row) => [row.id, row]));
  const b = new Map(after.map((row) => [row.id, row]));
  let changed = false;
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    if (!enabled && !stamps.has(id)) continue;
    if (JSON.stringify(a.get(id)) === JSON.stringify(b.get(id))) continue;
    stamps.set(id, imported && !stamps.has(id) ? 1 : Math.max(Date.now(), (stamps.get(id) ?? 0) + 1));
    changed = true;
  }
  if (changed)
    meta.put(
      [...stamps].map(([id, at]) => ({ id, at })),
      searchHistoryKey,
    );
  return enabled && changed;
}
