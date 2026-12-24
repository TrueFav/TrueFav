import { version } from '../../package.json';
import { editionName, identifyEdition } from '../lib/edition';
import { webext } from '../lib/extension';
import { currentLanguage, languageKey, uiText } from '../lib/i18n';
import { createShortcutStore, libraryShortcutsKey } from '../lib/library-shortcuts';
import { listLibraryPosts, searchRanking, subscribe } from '../lib/repository';
import { rankingKey } from '../lib/search-ranking';
import {
  showSidebarPinsKey,
  normalizeSidePanelSettings,
  panelTagLimit,
  panelTags,
  savedPanelLink,
  sidePanelCandidates,
  sidePanelNetwork,
  type SidePanelMode,
  type SidePanelSettings,
} from '../lib/side-panel';
import { listCardPins, onPinsChanged, setCardPin } from '../lib/pins';
import { isNoteUrl } from '../lib/note-url';
import { panelPin } from './panel-pin';
import { panelDetail } from './panel-detail';
import { detailVisit } from '../lib/library-visit';
import type { Favorite } from '../lib/types';
import { fold } from '../lib/query';
import { profileSidePanel } from './profile-side-panel';
import { profilePicker, closedLibrary } from './profile-picker';
import { createPanelCapture } from './panel-capture';
import { createPanelPresets } from './panel-presets';
import { createSideSearch } from './side-search';
import { chromeSiteIcon, watchSiteIcons } from './site-icons';
import { safeUrl } from '../lib/validation';
import { button, el, icon, iconButton } from './elements';
import { createPanelFilters, filterError, filterKey, networkName, panelModes } from './side-panel-filters';
import './styles/side-panel.css';

const api = webext();
const root = document.getElementById('panel')!;
document.documentElement.lang = currentLanguage();
const batch = 50;
let limit = batch;
let posts: Favorite[] = [];
let pinned: string[] = [];
let ranking: string[] | undefined;
let filters = normalizeSidePanelSettings();
const shortcuts = createShortcutStore(false);
let showIcons = false;
const status = el('p', 'panel-status');
status.setAttribute('role', 'status');

const header = el('header');
const brand = el('div', 'brand');
const edition = editionName(identifyEdition(false, false, api.runtime.id));
brand.append(el('strong', '', 'TrueFav'), el('small', '', edition + ' · ' + version));
const library = button(
  uiText('一覧を開く', 'Open library'),
  'panel-library',
  async () => {
    if (picker.current !== undefined) {
      await picker.send({ kind: 'focus' });
      return;
    }
    const ok = await api.runtime.sendMessage('truefav:side-panel:open-library').catch(() => false);
    status.textContent = ok ? '' : uiText('一覧を開けませんでした。', 'Couldn’t open the library.');
  },
  'external',
);
header.append(icon('heart', 'mark'), brand, library);

const { save, saved, syncCurrent, visit } = createPanelCapture(status, () => posts, load);
const port = (window as Window & { truefavSidebarPort?: MessagePort }).truefavSidebarPort;
if (port) {
  root.dataset.inPage = 'true';
  const hide = iconButton(
    uiText('すべてのタブでサイドバーを閉じる', 'Close sidebar in all tabs'),
    'close',
    () => port.postMessage('hide'),
  );
  header.append(hide);
  // バックグラウンドでも可視扱いの環境で、別タブに切り替えたら一覧を手放す。
  void api.tabs.getCurrent().then((owner) => {
    if (!owner?.active) return port.postMessage('suspend');
    api.tabs.onActivated.addListener(({ tabId, windowId }) => {
      if (windowId === owner.windowId && tabId !== owner.id) port.postMessage('suspend');
    });
  });
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.isTrusted) port.postMessage('activity');
      if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229 || !event.isTrusted) return;
      event.preventDefault();
      event.stopPropagation();
      if (!(other ? other.escape() : sideSearch.escape())) port.postMessage('hide');
    },
    true,
  );
  // 別プロセスのフレームにマウスが直接入ると、親で境界の通過を拾えないことがある。
  // ポインターの座標や入力内容は送らない。
  const entered = (e: PointerEvent) => {
    if (e.isTrusted) port.postMessage('inside');
  };
  document.addEventListener('pointerover', entered, true);
  document.addEventListener(
    'pointerout',
    (e) => {
      if (!e.relatedTarget && e.isTrusted) port.postMessage('outside');
    },
    true,
  );
  port.onmessage = ({ data }) => {
    if (data === 'focus') (other?.input ?? search).focus({ preventScroll: true });
    // 同じ要素に戻る場合は pointerover もないので、タイマー作動中だけ次の移動を確認する。
    if (data === 'watch') document.addEventListener('pointermove', entered, { once: true, passive: true });
  };
}
library.title = library.getAttribute('aria-label') || library.textContent!;
library.setAttribute('aria-label', library.title);

let pins: string[] = [];
let showPins = true;
let pinTicket = 0;
async function refreshPins() {
  const ticket = ++pinTicket;
  try {
    const [ids, local] = await Promise.all([listCardPins(), shortcuts.load()]);
    if (ticket !== pinTicket) return;
    const focused = document.activeElement
      ?.closest<HTMLElement>('.pin-link')
      ?.closest<HTMLElement>('.panel-row')?.dataset.id;
    pins = ids;
    pinned = local.pinned;
    render(true);
    if (focused) {
      const next = list.querySelector<HTMLButtonElement>('[data-id="' + CSS.escape(focused) + '"] .pin-link');
      (next ?? search).focus({ preventScroll: true });
    }
  } catch {
    status.textContent = filterError();
  }
}

const search = el('input');
search.type = 'search';
search.autocomplete = 'off';
search.placeholder = uiText('保存したリンクを検索', 'Search saved links');
search.setAttribute('aria-label', search.placeholder);
if (port) {
  const slim = matchMedia('(max-width: 156px)');
  const label = save.querySelector('span')!;
  const fullLabel = label.textContent!;
  save.title = fullLabel;
  save.setAttribute('aria-label', fullLabel);
  const fit = () => {
    label.textContent = slim.matches ? uiText('保存', 'Save') : fullLabel;
  };
  fit();
  slim.addEventListener('change', fit);
  search.placeholder = uiText('検索', 'Search');
}
const searchRow = el('div', 'panel-search');
searchRow.append(icon('search'), search);
const modes = el('div', 'panel-modes');
const labels = panelModes();
const modeButtons = (Object.keys(labels) as SidePanelMode[]).map((mode) => {
  const b = button(labels[mode], '', () => setFilters({ ...filters, mode, network: undefined }));
  b.dataset.mode = mode;
  return b;
});
modes.append(...modeButtons);
const preferences = el('details', 'panel-settings');
const summary = el('summary');
const filterTitle = uiText('絞り込み', 'Filters');
const current = el('span', '', filterTitle);
summary.append(icon('settings'), current, icon('chevron'));
const controls = createPanelFilters(setFilters, true);
const remember = button(
  uiText('この条件を初期表示にする', 'Use these filters by default'),
  'panel-default',
  async () => {
    try {
      await api.storage.local.set({ [filterKey]: filters });
      status.textContent = uiText('初期表示を保存しました。', 'Default filters saved.');
      preferences.open = false;
      summary.focus();
    } catch {
      status.textContent = filterError();
    }
  },
  'check',
);
preferences.append(summary, controls.fields, remember);
const quick = el('div', 'quick-tags');
const folders = el('details', 'panel-folders');
const folderTitle = el('summary');
const folderLabel = el('span');
folderTitle.append(icon('tag'), folderLabel, icon('chevron'));
const folderList = el('div', 'folder-list');
const folderSearch = el('input');
folderSearch.type = 'text';
folderSearch.autocomplete = 'off';
folderSearch.placeholder = uiText('タグを探す', 'Find a tag');
folderSearch.setAttribute('aria-label', folderSearch.placeholder);
const tagHelp = el(
  'small',
  'panel-filter-help',
  uiText(
    '複数のタグはすべて一致。検索語は空白で区切り、-語で除外。',
    'Match all selected tags. Separate keywords with spaces. Use -word to exclude.',
  ),
);
folders.append(folderTitle, tagHelp, folderSearch, folderList);
let folderTags: string[] = [];
let folderLimit = 30;
function toggleTag(tag?: string) {
  const tags = panelTags(filters);
  const next = !tag ? [] : tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag];
  setFilters({ ...filters, tags: next });
}
function showTags() {
  folderSearch.hidden = folderTags.length <= 12 && !folderSearch.value;
  const term = fold(folderSearch.value.trim());
  const matches = term ? folderTags.filter((t) => fold(t).includes(term)) : folderTags;
  const choose = (tag?: string) => {
    folderSearch.value = '';
    folderLimit = 30;
    folders.open = false;
    toggleTag(tag);
    folderTitle.focus();
  };
  const selected = panelTags(filters);
  const all = button(uiText('すべてのタグ', 'All tags'), '', () => choose(), 'grid');
  all.setAttribute('aria-pressed', String(!filters.tag));
  folderList.replaceChildren(
    all,
    ...matches.slice(0, folderLimit).map((t) => {
      const b = button(t, '', () => choose(t), 'tag');
      b.setAttribute('aria-pressed', String(selected.includes(t)));
      b.disabled = selected.length >= panelTagLimit && !selected.includes(t);
      b.title = t;
      return b;
    }),
  );
  if (matches.length > folderLimit)
    folderList.append(
      button(uiText('もっと見る', 'Show more'), '', () => {
        const previous = folderLimit;
        folderLimit += 30;
        showTags();
        (folderList.children[previous + 1] as HTMLElement)?.focus();
      }),
    );
}
folders.ontoggle = () => {
  if (folders.open) showTags();
};
folderSearch.oninput = () => {
  folderLimit = 30;
  showTags();
};
const recall = el('select', 'panel-recall');
const recallLabel = uiText('保存した検索を一覧で開く', 'Open a saved search in the library');
recall.setAttribute('aria-label', recallLabel);
recall.onchange = () => {
  if (recall.value) void visit({ kind: 'search', id: recall.value });
  recall.value = '';
};
recall.hidden = folders.hidden = true;
const heading = el('div', 'section-heading');
const title = el('h2');
const count = el('span', 'count');
count.setAttribute('role', 'status');
heading.append(title, count);
const list = el('div', 'panel-list');
const more = button(uiText('もっと見る', 'Show more'), 'more', () => {
  const previous = limit;
  limit += batch;
  render();
  list.querySelectorAll<HTMLElement>('.panel-item')[previous]?.focus();
});
more.hidden = true;
const sideSearch = createSideSearch(search, list, more, (reset = true) => {
  if (reset) limit = batch;
  return render();
});
search.addEventListener('input', () => {
  if (search.value) folders.open = false;
});
const top = el('div', 'panel-top');
const presets = createPanelPresets(
  () => ({ filters, query: search.value.trim() }),
  (next, text) => {
    // 選択しただけで検索語を外部の検索先に渡さない。
    sideSearch.clear();
    search.value = text;
    folders.open = false;
    folderSearch.value = '';
    folderLimit = 30;
    preferences.open = false;
    setFilters(next);
  },
);
search.addEventListener('input', presets.sync);
preferences.append(presets.form);
const primaryTop = [save, saved, status, searchRow, sideSearch.action, sideSearch.error, modes];
let other: ReturnType<typeof profileSidePanel> | undefined;
const picker = profilePicker(
  uiText('検索・保存する一覧', 'Library for searches and saves'),
  switchLibrary,
  () => {
    void other?.refresh();
  },
);
top.append(header, picker.select, ...primaryTop);
const activeFilters = el('div', 'active-panel-filters');
const chips = el('div', 'panel-filter-chips');
function clearFilters() {
  sideSearch.clear();
  folderSearch.value = '';
  folderLimit = 30;
  setFilters({ mode: filters.mode });
  search.focus();
}
const clearLabel = uiText('絞り込みを解除', 'Clear filters');
activeFilters.append(chips, button(clearLabel, 'panel-clear', clearFilters));
activeFilters.hidden = true;
const primaryBody = [
  presets.picker,
  presets.message,
  activeFilters,
  folders,
  preferences,
  quick,
  recall,
  heading,
  list,
  more,
];
root.append(top, ...primaryBody);

function switchLibrary() {
  other?.stop();
  other = undefined;
  sideSearch.clear();
  render();
  top.replaceChildren(header, picker.select);
  root.replaceChildren(top);
  library.disabled = picker.current === null;
  if (picker.current === undefined) {
    top.append(...primaryTop);
    root.append(...primaryBody);
    search.focus();
  } else if (picker.current) {
    other = profileSidePanel(picker, () => showPins);
    root.append(...other.body);
    other.input.focus();
  } else {
    const warning = el('p', 'panel-status', closedLibrary());
    warning.setAttribute('role', 'status');
    root.append(warning);
    picker.select.focus();
  }
}

function filterChip(label: string, remove: () => void) {
  const b = button(label, '', () => {
    const index = Array.from(chips.children).indexOf(b);
    remove();
    const next = chips.children[index] ?? chips.lastElementChild;
    if (next instanceof HTMLButtonElement) next.focus();
    else search.focus();
  });
  b.append(icon('close'));
  b.title = uiText('「{0}」を解除', 'Remove filter “{0}”', label);
  b.setAttribute('aria-label', b.title);
  return b;
}

function link(item: Favorite) {
  const note = isNoteUrl(item.url);
  const entry = note ? el('button', 'panel-item') : el('a', 'panel-item');
  const domain = note ? uiText('メモ', 'My note') : new URL(item.url).hostname.replace(/^www\./, '');
  if (entry instanceof HTMLAnchorElement) {
    entry.href = safeUrl(item.url);
    entry.target = '_blank';
    entry.rel = 'noopener noreferrer';
    const chosen = (event: MouseEvent) => {
      if (ranking && !event.defaultPrevented && (event.button === 0 || event.button === 1))
        void api.runtime
          .sendMessage({ type: 'truefav:quick-search:chosen', url: entry.href })
          .catch(() => {});
    };
    entry.addEventListener('click', chosen);
    entry.addEventListener('auxclick', chosen);
  } else {
    entry.type = 'button';
    entry.onclick = () => void visit({ kind: 'edit', id: item.id });
  }
  const network = sidePanelNetwork(item);
  const caption = item.kind === 'post' ? item.text || item.author.name : item.title || item.text;
  const info = el('span', 'item-info');
  const name = el('strong', '', caption || domain);
  name.dir = 'auto';
  info.append(name);
  if (caption || !note)
    info.append(el('small', '', network ? networkName(network) + ' · ' + domain : domain));
  const marker = el('span', 'item-icon');
  marker.append(icon(note ? 'memo' : network ? 'link' : 'bookmark'));
  if (showIcons && entry instanceof HTMLAnchorElement) {
    marker.classList.add('site-icon');
    marker.append(chromeSiteIcon(api, entry.href, 16));
  }
  if (network) marker.classList.add('social');
  entry.append(marker, info, icon(note ? 'memo' : 'external'));
  entry.title = !caption && note ? domain : name.textContent + ' · ' + domain;
  const row = el('div', 'panel-row');
  row.dataset.id = item.id;
  const pin = panelPin(caption || domain, pins.includes(item.id), async (enabled) => {
    try {
      await setCardPin(item.id, enabled);
    } catch {
      status.textContent = filterError();
    }
  });
  const edit = iconButton(
    uiText('タグを編集', 'Edit tags'),
    'tag',
    () => void visit({ kind: 'tags', id: item.id }),
  );
  row.append(
    entry,
    panelDetail(() => void visit(detailVisit(item))),
    edit,
    pin,
  );
  return row;
}

function setFilters(next: SidePanelSettings) {
  filters = normalizeSidePanelSettings(next);
  limit = batch;
  render(true);
}

function render(refreshControls = false): string | undefined {
  const query = search.value.trim();
  presets.sync();
  const result = sidePanelCandidates(posts, filters, {
    query,
    pinned,
    limit,
    links: showPins ? pins : [],
    pinnedNotes: showPins,
    ranking,
    excludeUrls: sideSearch.tabs.size ? sideSearch.tabs : undefined,
  });
  const { mode, tag, network } = filters;
  if (refreshControls) {
    const selected = panelTags(filters);
    chips.replaceChildren(...selected.map((t) => filterChip('#' + t, () => toggleTag(t))));
    if (network)
      chips.prepend(filterChip(networkName(network), () => setFilters({ ...filters, network: undefined })));
    activeFilters.hidden = !chips.childElementCount;
    for (const b of modeButtons) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    controls.update(filters, result);
    folders.hidden = !result.tags.length && !tag;
    folderLabel.textContent = tag
      ? uiText('タグを追加', 'Add a tag')
      : uiText('タグから探す', 'Browse by tag');
    folderTags = [...result.pinned, ...result.tags.filter((t) => !result.pinned.includes(t))];
    if (folders.open) showTags();
    else folderList.replaceChildren();
    const oldFocus = quick.contains(document.activeElement) ? document.activeElement?.textContent : undefined;
    quick.replaceChildren(
      ...result.pinned.map((t) => {
        const b = button('#' + t, '', () => toggleTag(t));
        b.setAttribute('aria-pressed', String(selected.includes(t)));
        b.disabled = selected.length >= panelTagLimit && !selected.includes(t);
        return b;
      }),
    );
    if (oldFocus)
      Array.from(quick.querySelectorAll('button'))
        .find((b) => b.textContent === oldFocus)
        ?.focus();
  }
  const selected = list.contains(document.activeElement) ? document.activeElement : null;
  const active =
    selected instanceof HTMLAnchorElement
      ? selected.href
      : selected instanceof HTMLButtonElement
        ? selected.dataset.url
        : undefined;
  title.textContent = query
    ? uiText('検索結果', 'Search results')
    : showPins && result.items.some((p) => pins.includes(p.id))
      ? uiText('固定と最近の保存', 'Pinned and recent')
      : uiText('最近の保存', 'Recent saves');
  // タグやSNSで絞り込むときは、該当する保存リンクを開いているタブだけに移動できる。
  const tabs = Array.from(sideSearch.tabs.values())
    .filter((tab) => (!tag && !network) || result.matchingTabs.has(tab.url))
    .map(sideSearch.tabButton);
  const total = result.total + tabs.length;
  count.textContent = String(total);
  // 保存したリンクとタブを1件にまとめた行でも、タイトルはタブ移動、詳細は保存カードを開く。
  const tabRows = tabs.map((tab) => {
    const url = tab.dataset.url!;
    const item = result.matchingTabs.has(url) && savedPanelLink(posts, url);
    if (!item) return tab;
    const row = el('div', 'panel-row');
    row.append(
      tab,
      panelDetail(() => void visit(detailVisit(item))),
    );
    return row;
  });
  list.replaceChildren(...tabRows, ...result.items.map(link));
  more.hidden = result.total <= result.items.length;
  if (active) {
    const match =
      tabs.find((b) => b.dataset.url === active) ??
      Array.from(list.querySelectorAll('a')).find((a) => a.href === active);
    (match ?? search).focus({ preventScroll: true });
  }
  if (total) return result.first?.url;
  const empty = el('div', 'empty');
  if (query || tag || network) {
    empty.append(
      icon('search'),
      el('strong', '', uiText('条件に合うリンクがありません', 'No matching links')),
    );
    if (activeFilters.hidden) empty.append(button(clearLabel, '', clearFilters));
  } else {
    const message = {
      bookmarks: uiText('まだブックマークがありません', 'No bookmarks yet'),
      social: uiText('まだSNSの投稿がありません', 'No social posts yet'),
      all: uiText('まだリンクがありません', 'No saved links yet'),
    };
    empty.append(icon('bookmark'), el('strong', '', message[mode]));
    if (mode === 'bookmarks')
      empty.append(
        el('span', '', uiText('投稿は「SNS」に表示されます。', 'Social posts are listed separately.')),
      );
  }
  list.append(empty);
}

let generation = 0;
let rankingRevision = 0;
async function refreshRanking() {
  const n = ++rankingRevision;
  const next = await searchRanking().catch(() => undefined);
  if (n !== rankingRevision) return;
  const reset = ranking && !next;
  ranking = next;
  // 別タブでリンクを選んでも、選択中の並びは次の入力まで変えない。
  if (reset && search.value.trim()) render();
}
async function load() {
  const current = ++generation;
  try {
    const [records, local, ids] = await Promise.all([
      listLibraryPosts(),
      shortcuts.load(),
      listCardPins(),
      refreshRanking(),
    ]);
    if (current !== generation) return;
    posts = records;
    pins = ids;
    pinned = local.pinned;
    recall.hidden = local.searches.length === 0;
    recall.replaceChildren(
      new Option(recallLabel, ''),
      ...local.searches.map((s) => new Option(s.name, s.id)),
    );
    render(true);
    void syncCurrent();
  } catch {
    if (current !== generation) return;
    count.textContent = '';
    more.hidden = true;
    list.replaceChildren(
      el('p', '', uiText('リンクを読み込めませんでした。', 'Couldn’t load links.')),
      button(uiText('再試行', 'Try again'), 'more', load),
    );
  }
}

watchSiteIcons(api, (enabled) => {
  showIcons = enabled;
  if (posts.length) render();
});

async function start() {
  // 初回描画前に絞り込みを読み、指定外の保存内容が一瞬見えることも防ぐ。
  try {
    const saved = await api.storage.local.get([filterKey, showSidebarPinsKey]);
    filters = normalizeSidePanelSettings(saved[filterKey]);
    showPins = saved[showSidebarPinsKey] !== false;
    folders.open = !filters.tag;
  } catch {
    list.replaceChildren(
      el('p', '', uiText('リンクを読み込めませんでした。', 'Couldn’t load links.')),
      button(uiText('再試行', 'Try again'), 'more', start),
    );
    return;
  }
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[showSidebarPinsKey]) {
      showPins = changes[showSidebarPinsKey].newValue !== false;
      render(true);
      void other?.refresh();
    }
    if (changes[filterKey]) setFilters(normalizeSidePanelSettings(changes[filterKey].newValue));
  });
  addEventListener('storage', (event) => {
    if (event.key === languageKey) location.reload();
  });
  const channel = new BroadcastChannel(libraryShortcutsKey);
  channel.onmessage = load;
  const rankChanges = new BroadcastChannel(rankingKey);
  rankChanges.onmessage = refreshRanking;
  subscribe(load);
  onPinsChanged(refreshPins);
  await load();
}
port?.postMessage({ type: 'ready', resize: uiText('サイドバーの幅を変更', 'Resize sidebar') });
void start();
