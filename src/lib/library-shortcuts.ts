import { uiText } from './i18n';
import { commitWrites, request } from './indexed-db';
import { getMeta, metaTransaction } from './repository';
import { JOURNAL_MODES, QUERY_KINDS, type Query } from './types';
import { UserError } from './user-error';

import { libraryShortcutsKey, notifyPins, recordTagPins } from './pins';
import { validLayout } from './library-preferences';
import { readSearchStamps, recordSearchEdits } from './search-stamps';

export { libraryShortcutsKey };
export const searchNameLimit = 80;
export type SavedSearch = { id: string; name: string; query: Query; layout?: string };
export type LibraryShortcuts = { searches: SavedSearch[]; pinned: string[] };
type Edit =
  | { type: 'pin'; tag: string; pinned: boolean }
  | { type: 'save'; name: string; query: Query; layout?: string }
  | { type: 'rename'; search: SavedSearch; name: string }
  | { type: 'replace'; search: SavedSearch; name: string; query: Query; layout?: string }
  | { type: 'layout'; search: SavedSearch; layout: string | undefined }
  | { type: 'delete'; search: SavedSearch };

const nonempty = (s: unknown): s is string => typeof s === 'string' && !!s.trim();
const validTag = (s: unknown): s is string => nonempty(s) && s.length <= 80;

// 検索中のオブジェクトや表示中のカードを保持しない。旧形式の「未整理」も読み戻せるようにする。
export function searchCriteria(input: Query): Query {
  const { text, tags, sourceSite, author, workTag, kind, sort, untagged, journal } = input;
  const query: Query = {
    text: text ?? '',
    tags: [...(tags ?? [])],
    kind: kind === 'untagged' ? 'all' : (kind ?? 'all'),
    sort: sort ?? 'saved-desc',
  };
  if (sourceSite) query.sourceSite = sourceSite;
  if (author) query.author = { key: author.key, label: author.label };
  if (workTag) query.workTag = { site: workTag.site, name: workTag.name };
  if (untagged || kind === 'untagged') query.untagged = true;
  if (journal !== undefined) query.journal = journal;
  return query;
}

export function hasSearch(query: Query) {
  return !!(
    query.text?.trim() ||
    query.tags?.length ||
    query.author ||
    query.workTag ||
    query.sourceSite ||
    query.untagged ||
    query.journal ||
    (query.kind && query.kind !== 'all') ||
    (query.sort && query.sort !== 'saved-desc')
  );
}

// 同じ投稿者が表示名を変更しても絞り込み先は変わらない。
export function searchKey(query: Query) {
  return JSON.stringify([
    query.text?.trim(),
    query.tags?.slice().sort(),
    query.author?.key,
    query.workTag?.site,
    query.workTag?.name,
    query.sourceSite,
    query.untagged,
    query.journal,
    query.kind,
    query.sort,
  ]);
}

function validSearch(row: SavedSearch) {
  const q = row?.query;
  return (
    nonempty(row?.id) &&
    nonempty(row.name) &&
    row.name.length <= searchNameLimit &&
    (row.layout === undefined || validLayout(row.layout)) &&
    q &&
    typeof q.text === 'string' &&
    Array.isArray(q.tags) &&
    q.tags.every(validTag) &&
    !!q.kind &&
    QUERY_KINDS.includes(q.kind) &&
    !!q.sort &&
    ['saved-desc', 'saved-asc', 'posted-desc', 'posted-asc'].includes(q.sort) &&
    (q.sourceSite === undefined || nonempty(q.sourceSite)) &&
    (q.untagged === undefined || typeof q.untagged === 'boolean') &&
    (q.journal === undefined || JOURNAL_MODES.includes(q.journal)) &&
    (q.author === undefined || (nonempty(q.author?.key) && nonempty(q.author?.label))) &&
    (q.workTag === undefined ||
      (nonempty(q.workTag?.name) && ['pixiv', 'seiga', 'niconico'].includes(q.workTag.site)))
  );
}

function read(data?: LibraryShortcuts): LibraryShortcuts {
  if (data === undefined) return { searches: [], pinned: [] };
  // 壊れた条件を取り除いて対象を広げたり、別の操作で上書きしたりしない。
  if (
    !Array.isArray(data?.pinned) ||
    !data.pinned.every(validTag) ||
    !Array.isArray(data.searches) ||
    !data.searches.every(validSearch)
  )
    throw new UserError(
      uiText(
        '保存した検索条件とピン留めを読み込めません。',
        'Could not read saved searches and pinned tags.',
      ),
    );
  return {
    pinned: [...new Set(data.pinned)],
    searches: data.searches.map(({ id, name, query, layout }) => ({
      id,
      name,
      query: searchCriteria(query),
      ...(layout && { layout }),
    })),
  };
}

// 復元時は未知の絞り込みを黙って捨てない。ファイルへのアクセス許可や実行中の状態は持ち込めない。
export function portableShortcuts(data: unknown) {
  const value = data as LibraryShortcuts;
  const checked = read(value);
  const distinct = new Set(checked.searches.map((s) => s.name.trim().normalize('NFC')));
  const allowed = new Set([
    'text',
    'tags',
    'sourceSite',
    'author',
    'workTag',
    'kind',
    'sort',
    'untagged',
    'journal',
  ]);
  if (
    !value ||
    distinct.size !== checked.searches.length ||
    checked.searches.some(
      (s, i) =>
        !hasSearch(s.query) ||
        !s.name.trim() ||
        s.name.trim().normalize('NFC').length > searchNameLimit ||
        s.id.length > 256 ||
        Object.keys(value.searches[i].query).some((key) => !allowed.has(key)),
    )
  )
    throw new Error('Invalid library shortcuts');
  return checked;
}

// 現在の並びを維持し、別の端末で同じ名前に異なる条件を保存していても両方残す。
export async function mergeShortcuts(input: LibraryShortcuts) {
  const incoming = portableShortcuts(input);
  const tx = await metaTransaction();
  const store = tx.objectStore('meta');
  const added = { searches: 0, pinned: 0 };
  let sendSearches = false;
  await commitWrites(tx, async () => {
    const local = read(await request(store.get(libraryShortcutsKey)));
    const tags = new Set(local.pinned);
    for (const tag of incoming.pinned) {
      if (tags.has(tag)) continue;
      tags.add(tag);
      local.pinned.push(tag);
      added.pinned++;
    }
    const names = new Map(local.searches.map((s) => [s.name, searchKey(s.query)]));
    // 同じ条件に別名を付けた場合も残す。枝番が元の別名と重ならないよう先に確保する。
    const reserved = new Set(incoming.searches.map((s) => s.name.trim().normalize('NFC')));
    const before = local.searches.slice();
    // 同じ一覧のバックアップを新しい端末で復元してから同期しても二重登録しない。
    // 手元で変更済み・削除済みのIDに対しては、復元した条件を別のものとして扱う。
    const usedIds = new Set([...before.map((row) => row.id), ...(await readSearchStamps(store)).keys()]);
    for (const { id: sourceId, name, query, layout } of incoming.searches) {
      const key = searchKey(query);
      const base = name.trim().normalize('NFC');
      let candidate = base;
      let n = 2;
      while (
        (names.has(candidate) && names.get(candidate) !== key) ||
        (candidate !== base && reserved.has(candidate))
      ) {
        const suffix = ' (' + n++ + ')';
        candidate = base.slice(0, searchNameLimit - suffix.length).replace(/[\ud800-\udbff]$/, '') + suffix;
      }
      if (names.get(candidate) === key) continue;
      names.set(candidate, key);
      const id =
        !usedIds.has(sourceId) && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(sourceId)
          ? sourceId
          : crypto.randomUUID();
      usedIds.add(id);
      local.searches.push({ id, name: candidate, query, ...(layout && { layout }) });
      added.searches++;
    }
    if (added.pinned) await recordTagPins(store, local.pinned, true);
    if (added.searches) sendSearches = await recordSearchEdits(store, before, local.searches, true);
    if (added.searches || added.pinned) store.put(local, libraryShortcutsKey);
  });
  if (added.pinned || sendSearches) notifyPins();
  if (added.searches || added.pinned) {
    try {
      const channel = new BroadcastChannel(libraryShortcutsKey);
      channel.postMessage('changed');
      channel.close();
    } catch {
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('focus'));
    }
  }
  return added;
}

function applyEdit(state: LibraryShortcuts, edit: Edit) {
  if (edit.type === 'pin') {
    if (!validTag(edit.tag)) throw new Error('Invalid tag');
    if (state.pinned.includes(edit.tag) !== edit.pinned) {
      if (edit.pinned) state.pinned.unshift(edit.tag);
      else state.pinned = state.pinned.filter((tag) => tag !== edit.tag);
    }
    return;
  }
  const { searches } = state;
  const existing = edit.type === 'save' ? undefined : searches.find((s) => s.id === edit.search.id);
  if (
    edit.type !== 'save' &&
    (!existing ||
      existing.name !== edit.search.name ||
      searchKey(existing.query) !== searchKey(edit.search.query))
  )
    throw new UserError(
      uiText(
        '別のタブで変更されました。開き直してください。',
        'Another tab changed this search. Reopen it and try again.',
      ),
    );
  if (edit.type === 'delete') {
    state.searches = searches.filter((row) => row !== existing);
    return;
  }
  if (edit.type === 'layout') {
    if (!existing) throw new Error('Invalid search');
    if (edit.layout === undefined) delete existing.layout;
    else if (validLayout(edit.layout)) existing.layout = edit.layout;
    else throw new Error('Invalid layout');
    return;
  }
  const name = edit.name.trim().normalize('NFC');
  if (!name || name.length > searchNameLimit)
    throw new UserError(
      uiText(
        '検索条件の名前を{0}文字以内で入力してください。',
        'Enter a search name of up to {0} characters.',
        searchNameLimit,
      ),
    );
  if (searches.some((s) => s !== existing && s.name === name))
    throw new UserError(
      uiText(
        'この名前は使用中です。別の名前を入力してください。',
        'This name is in use. Choose a different name.',
      ),
    );
  if (edit.type === 'save' || edit.type === 'replace') {
    const layout = edit.layout ?? existing?.layout;
    if (layout !== undefined && !validLayout(layout)) throw new Error('Invalid layout');
    const row = {
      id: existing?.id ?? crypto.randomUUID(),
      name,
      query: searchCriteria(edit.query),
      ...(layout && { layout }),
    };
    if (!validSearch(row) || !hasSearch(row.query)) throw new Error('Invalid search');
    // Androidのウィジェットは検索条件のIDを参照する。更新しても順番とIDは保つ。
    if (existing) searches[searches.indexOf(existing)] = row;
    else searches.unshift(row);
  } else if (existing) existing.name = name;
}

export function createShortcutStore(memoryOnly: boolean) {
  let demo = read();
  async function load() {
    return read(memoryOnly ? demo : await getMeta<LibraryShortcuts>(libraryShortcutsKey));
  }
  async function change(edit: Edit) {
    if (memoryOnly) {
      applyEdit(demo, edit);
      return read(demo);
    }
    // タブ間で同時に追加しても、後から保存した側が先の編集を消さない。
    const tx = await metaTransaction();
    const store = tx.objectStore('meta');
    let state: LibraryShortcuts;
    let pinsChanged = false;
    await commitWrites(tx, async () => {
      state = read(await request(store.get(libraryShortcutsKey)));
      const before = state.searches.map((row) => ({ ...row }));
      applyEdit(state, edit);
      if (edit.type === 'pin') pinsChanged = await recordTagPins(store, state.pinned);
      else pinsChanged = await recordSearchEdits(store, before, state.searches);
      if (state.searches.length || state.pinned.length) store.put(state, libraryShortcutsKey);
      else store.delete(libraryShortcutsKey);
    });
    if (pinsChanged) notifyPins();
    return state!;
  }
  return { load, change };
}

// すべてのカードから外れたタグも、ピン留めした本人が解除できるよう0件で残す。
export function pinnedFirst(rows: { tag: string; count: number }[], pinned: string[]) {
  if (!pinned.length) return rows;
  const rest = new Map(rows.map((row) => [row.tag, row]));
  const first = pinned.map((tag) => {
    const row = rest.get(tag);
    rest.delete(tag);
    return row ?? { tag, count: 0 };
  });
  return [...first, ...rest.values()];
}
