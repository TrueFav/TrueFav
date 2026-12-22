import { version } from '../../package.json';
import { editionName, identifyEdition } from '../lib/edition';
import { webext } from '../lib/extension';
import { currentLanguage, languageKey, uiText } from '../lib/i18n';
import { createShortcutStore, libraryShortcutsKey } from '../lib/library-shortcuts';
import { listLibraryPosts, searchRanking, subscribe } from '../lib/repository';
import { rankingKey } from '../lib/search-ranking';
import {
  linkPinsKey,
  linkPins,
  normalizeSidePanelSettings,
  panelTagLimit,
  panelTags,
  sidePanelCandidates,
  sidePanelNetwork,
  type SidePanelMode,
  type SidePanelSettings,
} from '../lib/side-panel';
import type { Favorite } from '../lib/types';
import { fold } from '../lib/query';
import { createPanelCapture } from './panel-capture';
import { createPanelPresets } from './panel-presets';
import { createSideSearch } from './side-search';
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
      if (!sideSearch.escape()) port.postMessage('hide');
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
    if (data === 'focus') search.focus({ preventScroll: true });
    // 同じ要素に戻る場合は pointerover もないので、タイマー作動中だけ次の移動を確認する。
    if (data === 'watch') document.addEventListener('pointermove', entered, { once: true, passive: true });
  };
}
library.title = library.getAttribute('aria-label') || library.textContent!;
library.setAttribute('aria-label', library.title);

let pins: string[] = [];
async function pinLink(id: string) {
  try {
    await navigator.locks.request(linkPinsKey, async () => {
      const local = await api.storage.local.get(linkPinsKey);
      const links = linkPins(local[linkPinsKey]);
      const existing = new Set(posts.map((p) => p.id));
      const keep = links.filter((key) => key !== id && existing.has(key));
      if (!links.includes(id)) {
        if (keep.length >= 50) {
          status.textContent = uiText('固定できるリンクは50件までです。', 'You can pin up to 50 links.');
          return;
        }
        keep.unshift(id);
      }
      await api.storage.local.set({ [linkPinsKey]: keep });
    });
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
  list.querySelectorAll('a')[previous]?.focus();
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
top.append(header, save, saved, status, searchRow, sideSearch.action, sideSearch.error, modes);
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
root.append(
  top,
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
);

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
  const a = el('a', 'panel-item');
  a.href = safeUrl(item.url);
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  const chosen = (event: MouseEvent) => {
    if (ranking && !event.defaultPrevented && (event.button === 0 || event.button === 1))
      void api.runtime.sendMessage({ type: 'truefav:quick-search:chosen', url: a.href }).catch(() => {});
  };
  a.addEventListener('click', chosen);
  a.addEventListener('auxclick', chosen);
  const domain = new URL(a.href).hostname.replace(/^www\./, '');
  const network = sidePanelNetwork(item);
  const caption = item.kind === 'post' ? item.text || item.author.name : item.title || item.text;
  const info = el('span', 'item-info');
  const name = el('strong', '', caption || domain);
  name.dir = 'auto';
  info.append(name, el('small', '', network ? networkName(network) + ' · ' + domain : domain));
  const marker = el('span', 'item-icon');
  marker.append(icon(network ? 'link' : 'bookmark'));
  if (showIcons) {
    // Chromeの内部URLだけを使う。見つからなくてもリンク先に問い合わせない。
    const src = new URL(api.runtime.getURL('/_favicon/'));
    src.searchParams.set('pageUrl', a.href);
    src.searchParams.set('size', '16');
    const image = el('img');
    image.alt = '';
    image.width = image.height = 16;
    image.loading = 'lazy';
    image.referrerPolicy = 'no-referrer';
    image.onerror = () => image.remove();
    image.src = src.href;
    marker.classList.add('site-icon');
    marker.append(image);
  }
  if (network) marker.classList.add('social');
  a.append(marker, info, icon('external'));
  a.title = name.textContent + ' · ' + domain;
  const row = el('div', 'panel-row');
  row.dataset.id = item.id;
  const isPinned = pins.includes(item.id);
  const pin = iconButton(
    isPinned ? uiText('リンクの固定を解除', 'Unpin link') : uiText('リンクを固定', 'Pin link'),
    'bookmark',
    () => void pinLink(item.id),
  );
  pin.classList.add('pin-link');
  pin.setAttribute('aria-pressed', String(isPinned));
  const edit = iconButton(
    uiText('タグを編集', 'Edit tags'),
    'tag',
    () => void visit({ kind: 'tags', id: item.id }),
  );
  row.append(a, edit, pin);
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
    links: pins,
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
    : result.items.some((p) => pins.includes(p.id))
      ? uiText('固定と最近の保存', 'Pinned and recent')
      : uiText('最近の保存', 'Recent saves');
  // タグやSNSで絞り込むときは、該当する保存リンクを開いているタブだけに移動できる。
  const tabs = Array.from(sideSearch.tabs.values())
    .filter((tab) => (!tag && !network) || result.matchingTabs.has(tab.url))
    .map(sideSearch.tabButton);
  const total = result.total + tabs.length;
  count.textContent = String(total);
  list.replaceChildren(...tabs, ...result.items.map(link));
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
    const [records, local] = await Promise.all([listLibraryPosts(), shortcuts.load(), refreshRanking()]);
    if (current !== generation) return;
    posts = records;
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

// オン・オフは権限の状態から毎回判断し、保存データには持たせない。
let iconCheck = 0;
async function refreshIcons(changes?: chrome.permissions.Permissions) {
  if (changes && !changes.permissions?.includes('favicon')) return;
  const current = ++iconCheck;
  const enabled = await api.permissions.contains({ permissions: ['favicon'] }).catch(() => false);
  if (current !== iconCheck || enabled === showIcons) return;
  showIcons = enabled;
  if (posts.length) render();
}
api.permissions.onAdded.addListener(refreshIcons);
api.permissions.onRemoved.addListener(refreshIcons);
void refreshIcons();

async function start() {
  // 初回描画前に絞り込みを読み、指定外の保存内容が一瞬見えることも防ぐ。
  try {
    const saved = await api.storage.local.get([filterKey, linkPinsKey]);
    filters = normalizeSidePanelSettings(saved[filterKey]);
    pins = linkPins(saved[linkPinsKey]);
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
    if (changes[linkPinsKey]) {
      const focused = (document.activeElement as HTMLElement)?.closest<HTMLElement>('.panel-row')?.dataset.id;
      pins = linkPins(changes[linkPinsKey].newValue);
      render();
      if (focused)
        list
          .querySelector<HTMLButtonElement>('[data-id="' + CSS.escape(focused) + '"] .pin-link')
          ?.focus({ preventScroll: true });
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
  await load();
}
port?.postMessage({ type: 'ready', resize: uiText('サイドバーの幅を変更', 'Resize sidebar') });
void start();
