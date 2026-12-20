import { uiText } from './i18n';
import { commitWrites, request } from './indexed-db';
import { getMeta, metaTransaction } from './repository';
import { QUERY_KINDS, type Query } from './types';
import { UserError } from './user-error';

// 同期、引き継ぎ、JSONLの対象にならない、このブラウザの一覧専用の設定。
export const libraryShortcutsKey = 'truefav-library-shortcuts-v1';
export const searchNameLimit = 80;
export type SavedSearch = { id: string; name: string; query: Query };
export type LibraryShortcuts = { searches: SavedSearch[]; pinned: string[] };
type Edit =
  | { type: 'pin'; tag: string; pinned: boolean }
  | { type: 'save'; name: string; query: Query }
  | { type: 'rename'; search: SavedSearch; name: string }
  | { type: 'delete'; search: SavedSearch };

const nonempty = (s: unknown): s is string => typeof s === 'string' && !!s.trim();
const validTag = (s: unknown): s is string => nonempty(s) && s.length <= 80;

// 検索中のオブジェクトや表示中のカードを保持しない。旧形式の「未整理」も読み戻せるようにする。
export function searchCriteria(input: Query): Query {
  const { text, tags, sourceSite, author, workTag, kind, sort, untagged } = input;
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
    searches: data.searches.map(({ id, name, query }) => ({
      id,
      name,
      query: searchCriteria(query),
    })),
  };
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
  if (edit.type !== 'save' && (!existing || existing.name !== edit.search.name))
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
  if (edit.type === 'save') {
    const row = { id: crypto.randomUUID(), name, query: searchCriteria(edit.query) };
    if (!validSearch(row) || !hasSearch(row.query)) throw new Error('Invalid search');
    searches.unshift(row);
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
    await commitWrites(tx, async () => {
      state = read(await request(store.get(libraryShortcutsKey)));
      applyEdit(state, edit);
      if (state.searches.length || state.pinned.length) store.put(state, libraryShortcutsKey);
      else store.delete(libraryShortcutsKey);
    });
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
