import { commitWrites, request } from './indexed-db';
import { portableShortcuts, searchNameLimit, type SavedSearch } from './library-shortcuts';
import { searchSyncEnabled } from './library-preferences';
import { libraryShortcutsKey, notifyPins } from './pins';
import { libraryDatabase } from './profile-context';
import { metaTransaction } from './repository-state';
import { readSearchStamps, searchHistoryKey, type SearchStamp } from './search-stamps';

type Entry = SearchStamp & { search?: SavedSearch };
export type SearchState = { version: 1; entries: Entry[] };
const byId = (a: Entry, b: Entry) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function parseSearches(data: unknown): SearchState {
  const state = data as SearchState;
  if (state?.version !== 1 || !Array.isArray(state.entries) || Object.keys(state).length !== 2)
    throw Error('Invalid search file');
  const seen = new Set<string>();
  const entries = state.entries.map(({ id, at, search }) => {
    if (
      typeof id !== 'string' ||
      !id.trim() ||
      id.length > 256 ||
      seen.has(id) ||
      !Number.isSafeInteger(at) ||
      at < 1 ||
      at >= Number.MAX_SAFE_INTEGER
    )
      throw Error('Invalid saved search');
    seen.add(id);
    if (search === undefined) return { id, at };
    if (search.id !== id) throw Error('Invalid saved search id');
    const row = portableShortcuts({ pinned: [], searches: [search] }).searches[0];
    return { id, at, search: row };
  });
  return { version: 1, entries: entries.sort(byId) };
}

async function read(meta: IDBObjectStore) {
  const [raw, stamps] = await Promise.all([request(meta.get(libraryShortcutsKey)), readSearchStamps(meta)]);
  const local = portableShortcuts(raw ?? { searches: [], pinned: [] });
  const entries: Entry[] = local.searches.map((search) => {
    const at = stamps.get(search.id) ?? 1;
    stamps.delete(search.id);
    return { id: search.id, at, search };
  });
  for (const [id, at] of stamps) entries.push({ id, at });
  return { local, state: parseSearches({ version: 1, entries }) };
}

// 条件のIDはAndroidのウィジェットから参照される。同名の条件でも統合せず、ID順に枝番を付ける。
function uniqueNames(entries: Entry[]) {
  const taken = new Set<string>();
  const reserved = new Set(entries.map((row) => row.search?.name));
  return entries.map((row) => {
    if (!row.search) return row;
    const base = row.search.name;
    let name = base;
    for (let i = 2; taken.has(name) || (name !== base && reserved.has(name)); i++) {
      const suffix = ' (' + i + ')';
      name = base.slice(0, searchNameLimit - suffix.length).replace(/[\ud800-\udbff]$/, '') + suffix;
    }
    taken.add(name);
    return name === base ? row : { ...row, search: { ...row.search, name } };
  });
}

export function combineSearches(a: SearchState, b: SearchState): SearchState {
  const entries = new Map(a.entries.map((row) => [row.id, row]));
  for (const row of b.entries) {
    const prior = entries.get(row.id);
    // 同一ミリ秒の削除を優先し、同時編集はどちらから処理しても同じ版を選ぶ。
    if (
      !prior ||
      row.at > prior.at ||
      (row.at === prior.at &&
        prior.search &&
        (!row.search || JSON.stringify(row.search) > JSON.stringify(prior.search)))
    )
      entries.set(row.id, row);
  }
  return { version: 1, entries: uniqueNames([...entries.values()].sort(byId)) };
}

export async function readSearchState() {
  const meta = (await libraryDatabase()).transaction('meta').objectStore('meta');
  if (!(await searchSyncEnabled(meta))) return;
  return (await read(meta)).state;
}

export async function mergeSearchState(state: SearchState) {
  const incoming = parseSearches(state);
  const tx = await metaTransaction();
  const meta = tx.objectStore('meta');
  let changed = false;
  await commitWrites(tx, async () => {
    if (!(await searchSyncEnabled(meta))) return;
    const { state: before, local } = await read(meta);
    const next = combineSearches(before, incoming);
    if (JSON.stringify(before) === JSON.stringify(next)) return;
    const position = new Map(local.searches.map(({ id }, i) => [id, i]));
    const searches = next.entries.flatMap((row) => (row.search ? [row.search] : []));
    searches.sort((a, b) => (position.get(a.id) ?? Infinity) - (position.get(b.id) ?? Infinity));
    meta.put(
      next.entries.map(({ id, at }) => ({ id, at })),
      searchHistoryKey,
    );
    if (searches.length || local.pinned.length)
      meta.put({ searches, pinned: local.pinned }, libraryShortcutsKey);
    else meta.delete(libraryShortcutsKey);
    changed = true;
  });
  if (changed) notifyPins(true);
}
