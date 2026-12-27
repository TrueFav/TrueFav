import { commitWrites, request } from './indexed-db';
import { getMeta, metaTransaction } from './repository-state';
import { libraryDatabase } from './profile-context';
import { notifyPins } from './pins';
import { enableSearchSync, searchConsentKey, searchSyncEnabled } from './search-stamps';
export { searchConsentKey, searchSyncEnabled };

// サイズと同期の許可は端末に残し、タグ名に対応する見た目と並びだけを同期する。
export interface TagAppearance {
  color?: string;
  icon?: string;
  layout?: string;
}
export interface LibraryPreferences {
  order: string[];
  tags: Map<string, TagAppearance>;
  syncSearches: boolean;
}
type AppearanceMark = { id: string; at: number; name?: string; value: TagAppearance };
export interface AppearanceState {
  version: 1;
  order?: { at: number; ids: string[] };
  tags: AppearanceMark[];
}

const key = 'truefav-tag-appearance-v1';
const empty = (): AppearanceState => ({ version: 1, tags: [] });
export const tagIcons = [
  'heart',
  'bookmark',
  'image',
  'play',
  'link',
  'memo',
  'pin',
  'file',
  'sparkle',
  'tag',
] as const;
const icons = new Set<string>(tagIcons);
const validTag = (tag: string) => typeof tag === 'string' && !!tag.trim() && tag.length <= 80;
// 解除後は見出しを残さず、同じタグに対する古い設定と照合するためのIDだけを残す。
// IDは匿名化を保証しない。バックアップには解除したタグのIDも出力しない。
async function tagId(name: string) {
  requireValid(validTag(name));
  const data = new TextEncoder().encode('truefav:tag-view:1:' + JSON.stringify(name));
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join('');
}
const validTime = (at: number) => Number.isSafeInteger(at) && at > 0 && at < Number.MAX_SAFE_INTEGER;
export const validLayout = (id: unknown): id is string =>
  typeof id === 'string' && /^[a-z][a-z0-9_-]{0,63}$/i.test(id);
function requireValid(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid tag appearance');
}

function appearance(value: TagAppearance) {
  requireValid(value && typeof value === 'object' && !Array.isArray(value));
  const { color, icon, layout } = value;
  requireValid(Object.keys(value).every((k) => ['color', 'icon', 'layout'].includes(k)));
  requireValid(color === undefined || (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)));
  requireValid(icon === undefined || icons.has(icon));
  requireValid(layout === undefined || validLayout(layout));
  return { ...(color && { color }), ...(icon && { icon }), ...(layout && { layout }) };
}

export function parseAppearances(data: unknown): AppearanceState {
  const state = data as AppearanceState;
  requireValid(state?.version === 1 && Array.isArray(state.tags));
  const order = state.order;
  requireValid(Object.keys(state).length === (order === undefined ? 2 : 3));
  const seen = new Set<string>();
  const tags = state.tags
    .map((row) => {
      requireValid(
        row &&
          typeof row.id === 'string' &&
          /^[a-f0-9]{64}$/.test(row.id) &&
          validTime(row.at) &&
          !seen.has(row.id),
      );
      seen.add(row.id);
      const value = appearance(row.value);
      if (!Object.keys(value).length) {
        requireValid(row.name === undefined && Object.keys(row).length === 3);
        return { id: row.id, at: row.at, value };
      }
      requireValid(row.name && validTag(row.name) && Object.keys(row).length === 4);
      return { id: row.id, at: row.at, name: row.name, value };
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (order === undefined) return { version: 1, tags };
  requireValid(
    order &&
      validTime(order.at) &&
      Array.isArray(order.ids) &&
      order.ids.every(validTag) &&
      new Set(order.ids).size === order.ids.length &&
      Object.keys(order).length === 2,
  );
  return { version: 1, order: { at: order.at, ids: [...order.ids] }, tags };
}

export async function checkedAppearances(input: unknown) {
  const state = parseAppearances(input);
  for (let offset = 0; offset < state.tags.length; offset += 64) {
    await Promise.all(
      state.tags.slice(offset, offset + 64).map(async (row) => {
        if (row.name) requireValid(row.id === (await tagId(row.name)));
      }),
    );
  }
  return state;
}

// 他端末で別々のタグを装飾しても残す。空の装飾は解除の時刻を残し、古い版で復活させない。
function newer<T extends { at: number }>(a: T | undefined, b: T) {
  if (!a || b.at > a.at || (a.at === b.at && JSON.stringify(b) > JSON.stringify(a))) return b;
  return a;
}
export function combineAppearances(a: AppearanceState, b: AppearanceState) {
  const rows = new Map(a.tags.map((row) => [row.id, row]));
  for (const row of b.tags) rows.set(row.id, newer(rows.get(row.id), row));
  const order = b.order ? newer(a.order, b.order) : a.order;
  return parseAppearances({ version: 1, ...(order && { order }), tags: [...rows.values()] });
}

const nextTime = (last = 0) => Math.max(Date.now(), last + 1);
function result(state: AppearanceState, syncSearches: boolean): LibraryPreferences {
  return {
    order: state.order?.ids.slice() ?? [],
    tags: new Map(state.tags.flatMap((row) => (row.name ? [[row.name, { ...row.value }] as const] : []))),
    syncSearches,
  };
}
export async function readAppearances(meta?: IDBObjectStore) {
  const value = meta ? await request(meta.get(key)) : await getMeta(key);
  return value === undefined ? empty() : parseAppearances(value);
}

async function write(edit: (state: AppearanceState) => AppearanceState, enabled?: boolean, received = false) {
  const tx = await metaTransaction();
  const meta = tx.objectStore('meta');
  let changed = false;
  let current: LibraryPreferences;
  await commitWrites(tx, async () => {
    const [before, sync] = await Promise.all([readAppearances(meta), searchSyncEnabled(meta)]);
    const next = parseAppearances(edit(before));
    if (JSON.stringify(before) !== JSON.stringify(next)) {
      meta.put(next, key);
      changed = true;
    }
    if (enabled !== undefined && enabled !== sync) {
      if (enabled) await enableSearchSync(meta);
      else meta.delete(searchConsentKey);
      changed = true;
    }
    current = result(next, enabled ?? sync);
  });
  if (changed) notifyPins(received);
  return current!;
}

export async function mergeAppearances(state: AppearanceState) {
  const remote = await checkedAppearances(state);
  return write((local) => combineAppearances(local, remote), undefined, true);
}

// バックアップには現在の見た目だけを収める。端末の許可・削除記録・同期用の時刻は引き継がない。
export async function portableAppearances() {
  const state = await readAppearances();
  const active = state.tags.filter((row) => Object.keys(row.value).length);
  const ids = state.order?.ids;
  if (!active.length && !ids?.length) return;
  return parseAppearances({
    version: 1,
    ...(ids?.length && { order: { at: 1, ids } }),
    tags: active.map((row) => ({ ...row, at: 1 })),
  });
}

export async function importAppearances(input: AppearanceState) {
  const saved = await checkedAppearances(input);
  return write((local) => {
    const seen = new Set(local.tags.map((row) => row.id));
    const tags = local.tags.concat(
      saved.tags.filter((row) => !seen.has(row.id)).map((row) => ({ ...row, at: 1 })),
    );
    const order = local.order ?? (saved.order && { at: 1, ids: saved.order.ids });
    return { version: 1, ...(order && { order }), tags };
  });
}

export function createPreferenceStore(memoryOnly: boolean) {
  let demo = empty();
  let demoSync = false;
  const update = async (edit: (state: AppearanceState) => AppearanceState, enabled?: boolean) => {
    if (!memoryOnly) return write(edit, enabled);
    demo = parseAppearances(edit(demo));
    demoSync = enabled ?? demoSync;
    return result(demo, demoSync);
  };
  return {
    async load() {
      if (memoryOnly) return result(demo, demoSync);
      const meta = (await libraryDatabase()).transaction('meta').objectStore('meta');
      const [state, sync] = await Promise.all([readAppearances(meta), searchSyncEnabled(meta)]);
      return result(state, sync);
    },
    async setTag(name: string, patch: TagAppearance) {
      const id = await tagId(name);
      return update((state) => {
        const previous = state.tags.find((row) => row.id === id);
        const value = { ...previous?.value, ...patch };
        for (const field of ['color', 'icon', 'layout'] as const) {
          if (value[field] === '' || value[field] === undefined) delete value[field];
        }
        const checked = appearance(value);
        if (JSON.stringify(previous?.value ?? {}) === JSON.stringify(checked)) return state;
        const changed = {
          id,
          at: nextTime(previous?.at),
          ...(Object.keys(checked).length && { name }),
          value: checked,
        };
        return { ...state, tags: [...state.tags.filter((row) => row.id !== id), changed] };
      });
    },
    forgetTags(tags: readonly string[]) {
      const removed = new Set(tags);
      return update((state) => {
        const next = state.tags.map((row) =>
          row.name && removed.has(row.name) ? { id: row.id, at: nextTime(row.at), value: {} } : row,
        );
        const ids = state.order?.ids.filter((name) => !removed.has(name));
        if (!ids || ids.length === state.order?.ids.length) return { ...state, tags: next };
        return { version: 1, order: { at: nextTime(state.order?.at), ids }, tags: next };
      });
    },
    setOrder(tags: readonly string[]) {
      const ids = [...tags];
      return update((state) =>
        JSON.stringify(ids) === JSON.stringify(state.order?.ids ?? [])
          ? state
          : { ...state, order: { at: nextTime(state.order?.at), ids } },
      );
    },
    setSyncSearches(enabled: boolean) {
      requireValid(typeof enabled === 'boolean');
      return update((state) => state, enabled);
    },
  };
}
