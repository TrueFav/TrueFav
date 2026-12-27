import { createPreferenceStore, type LibraryPreferences } from '../lib/library-preferences';
import {
  createShortcutStore,
  searchKey,
  type SavedSearch,
  type LibraryShortcuts,
} from '../lib/library-shortcuts';
import { layoutOwner, orderTags, type CountedTag } from '../lib/tag-organization';
import type { Query } from '../lib/types';
import { action } from './dialogs';

interface LayoutSwitch {
  current(): string;
  context(id: string | undefined, save?: (id: string) => void): void;
}
type Edit = Parameters<ReturnType<typeof createShortcutStore>['change']>[0];

// 表示プラグインには検索語もタグ名も渡さない。共通の表示形式IDだけで連携する。
export function createLibraryLayoutContext(memoryOnly: boolean, shortcuts = createShortcutStore(memoryOnly)) {
  const store = createPreferenceStore(memoryOnly);
  let preferences: LibraryPreferences = { tags: new Map(), order: [], syncSearches: false };
  let state: LibraryShortcuts = { searches: [], pinned: [] };
  let selected: string | undefined;
  let active: LayoutSwitch | undefined;
  let revision = 0;
  let last = '';
  let currentQuery: Query = {};
  let loaded = false;
  let onLoaded: ((state: LibraryShortcuts) => void) | undefined;

  function update(layout: LayoutSwitch | undefined, query: Query) {
    currentQuery = query;
    if (layout !== active) last = '';
    active = layout;
    if (!layout || !loaded) return;
    const owner = layoutOwner(query, state.searches, selected);
    const search = owner?.search;
    const tag = owner?.tag;
    const choice = search?.layout ?? (tag ? preferences.tags.get(tag)?.layout : undefined);
    const key = JSON.stringify([search?.id, tag, choice, search && searchKey(search.query)]);
    if (key === last) return;
    last = key;
    layout.context(
      choice,
      search || tag
        ? (id) =>
            void action(async () => {
              try {
                if (search) await shortcuts.change({ type: 'layout', search, layout: id });
                else if (tag) await store.setTag(tag, { layout: id });
              } finally {
                last = '';
                await refresh();
              }
            })
        : undefined,
    );
  }

  async function refresh() {
    const run = ++revision;
    const [prefs, next] = await Promise.all([store.load(), shortcuts.load()]);
    if (run !== revision) return;
    preferences = prefs;
    state = next;
    loaded = true;
    update(active, currentQuery);
    onLoaded?.(next);
    return next;
  }

  async function change(edit: Edit) {
    const saving = edit.type === 'save' || edit.type === 'replace';
    const layout = active?.current();
    const next = await shortcuts.change(saving && layout ? { ...edit, layout } : edit);
    if (saving) selected = next.searches.find((s) => s.name === edit.name.trim().normalize('NFC'))?.id;
    await refresh();
  }

  return {
    store,
    refresh,
    change,
    update,
    onLoaded: (listener: (next: LibraryShortcuts) => void) => {
      onLoaded = listener;
    },
    select: (entry: SavedSearch) => {
      selected = entry.id;
    },
    preferences: () => preferences,
    shortcuts: () => state,
    order: (rows: CountedTag[]) => orderTags(rows, preferences.order),
  };
}
export type LibraryLayoutContext = ReturnType<typeof createLibraryLayoutContext>;
