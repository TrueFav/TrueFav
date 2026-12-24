import { onPinsChanged } from '../lib/pins';
import { dragPin, orderButton } from './pin-order';
import { uiText } from '../lib/i18n';
import {
  createShortcutStore,
  hasSearch,
  libraryShortcutsKey,
  pinnedFirst,
  searchCriteria,
  searchKey,
  type LibraryShortcuts,
  type SavedSearch,
} from '../lib/library-shortcuts';
import type { Query } from '../lib/types';
import { action, toast } from './dialogs';
import { button, el, icon } from './elements';
import { editSearch, savedSearchRow, saveLabel, savedLabel } from './saved-search';
import { isDemo, library, query } from './library-state';
import './styles/library-shortcuts.css';

interface Options {
  apply(query: Query): void;
  redraw(): void;
}

const demoHint = () => uiText('デモでの変更は保存されません。', 'Changes in the demo won’t be saved.');

export function createLibraryShortcuts(options: Options) {
  const store = createShortcutStore(isDemo);
  const section = el('nav', 'saved-searches');
  section.hidden = true;
  section.setAttribute('aria-label', savedLabel());
  const buttons = new Map<HTMLButtonElement, string>();
  const pins = new Map<string, HTMLButtonElement>();
  const save = button(saveLabel(), 'save-search', () => edit(), 'bookmark');
  save.setAttribute('aria-haspopup', 'dialog');
  let state: LibraryShortcuts = { searches: [], pinned: [] };
  const arrange = orderButton('tag', () => state.pinned.map((id) => ({ id, label: id })));
  arrange.hidden = true;
  let started = false,
    revision = 0;
  let channel: BroadcastChannel | undefined;

  function drawSearches() {
    buttons.clear();
    section.hidden = !state.searches.length;
    const heading = el('div', 'tags-heading');
    heading.append(el('span', 'section-label', savedLabel()), icon('bookmark'));
    section.replaceChildren(heading);
    for (const search of state.searches) {
      const { row, open } = savedSearchRow(search, options.apply, edit);
      buttons.set(open, searchKey(search.query));
      section.append(row);
    }
  }

  async function refresh() {
    const version = ++revision;
    const next = await store.load();
    if (version !== revision) return;
    const changed = JSON.stringify(state.pinned) !== JSON.stringify(next.pinned);
    const searchesChanged = JSON.stringify(state.searches) !== JSON.stringify(next.searches);
    state = next;
    arrange.hidden = isDemo || state.pinned.length < 2;
    if (changed) options.redraw();
    if (searchesChanged) drawSearches();
    update();
  }

  // 一覧を実際に描画するまで端末の保存領域には触れない。通知には検索語もタグも含めない。
  function start() {
    started = true;
    const reload = () => void action(refresh);
    if (!isDemo) {
      onPinsChanged(reload);
      try {
        channel = new BroadcastChannel(libraryShortcutsKey);
        channel.onmessage = reload;
      } catch {
        window.addEventListener('focus', reload);
      }
      window.addEventListener('pageshow', (event) => {
        if (event.persisted) reload();
      });
    }
    reload();
  }

  function update() {
    if (!started) start();
    const criteria = searchCriteria(query);
    save.disabled = library.loadFailed || !hasSearch(criteria);
    save.title = save.disabled
      ? uiText('検索語を入力するか、絞り込みを選びます。', 'Enter a search term or select a filter.')
      : saveLabel();
    const key = searchKey(criteria);
    for (const [btn, value] of buttons) {
      if (value === key) btn.setAttribute('aria-current', 'true');
      else btn.removeAttribute('aria-current');
    }
  }

  async function change(edit: Parameters<typeof store.change>[0]) {
    await store.change(edit);
    channel?.postMessage('changed');
    await refresh();
  }

  function edit(existing?: SavedSearch) {
    editSearch(
      query,
      change,
      isDemo
        ? demoHint()
        : uiText(
            '検索条件は選んだ場合だけバックアップや引き継ぎに含めます。検索条件は同期やAI共有に含めません。ファイルの検索情報を使う許可は保存しません。',
            'Saved searches are included in backups and transfers only by choice. They are excluded from sync and AI sharing. Permission to use file search data is not saved.',
          ),
      existing,
    );
  }

  function order(tags: { tag: string; count: number }[]) {
    pins.clear();
    return pinnedFirst(tags, state.pinned);
  }

  function tagRow(btn: HTMLButtonElement, tag: string) {
    const row = el('div', 'shortcut-row');
    const pinned = state.pinned.includes(tag);
    const pin = el('button', 'pin-tag');
    pin.type = 'button';
    pin.title = pinned
      ? uiText('「{0}」のピン留めを解除', 'Unpin “{0}”', tag)
      : uiText('「{0}」をピン留め', 'Pin “{0}”', tag);
    pin.setAttribute('aria-label', pin.title);
    pin.setAttribute('aria-pressed', String(pinned));
    pin.append(icon('pin'));
    pin.onclick = () =>
      void action(async () => {
        pin.disabled = true;
        try {
          await change({ type: 'pin', tag, pinned: !pinned });
          // 長い一覧の末尾から先頭へ動いたボタンを、キーボードでも見失わないようにする。
          pins.get(tag)?.focus();
          toast(
            pinned
              ? uiText('ピン留めを解除しました', 'Tag unpinned')
              : isDemo
                ? demoHint()
                : uiText('タグをピン留めしました', 'Tag pinned'),
          );
        } finally {
          pin.disabled = false;
        }
      });
    pin.value = tag;
    if (pinned && !isDemo) dragPin(pin, 'tag');
    pins.set(tag, pin);
    btn.title = tag;
    row.append(btn, pin);
    return row;
  }

  return { section, save, update, order, tagRow, arrange };
}
