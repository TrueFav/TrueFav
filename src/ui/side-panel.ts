import { version } from '../../package.json';
import { editionName, identifyEdition } from '../lib/edition';
import { webext } from '../lib/extension';
import { currentLanguage, languageKey, uiText } from '../lib/i18n';
import { createShortcutStore, libraryShortcutsKey } from '../lib/library-shortcuts';
import { listLibraryPosts, subscribe } from '../lib/repository';
import {
  normalizeSidePanelSettings,
  sidePanelCandidates,
  sidePanelNetwork,
  type SidePanelMode,
  type SidePanelSettings,
} from '../lib/side-panel';
import type { Favorite } from '../lib/types';
import { safeUrl } from '../lib/validation';
import { button, el, icon } from './elements';
import { createPanelFilters, filterError, filterKey, networkName, panelModes } from './side-panel-filters';
import './styles/side-panel.css';

const api = webext();
const root = document.getElementById('panel')!;
document.documentElement.lang = currentLanguage();
const batch = 50;
let limit = batch;
let posts: Favorite[] = [];
let pinned: string[] = [];
let filters = normalizeSidePanelSettings();
const shortcuts = createShortcutStore(false);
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

const unavailable = () =>
  uiText(
    'このページを右クリックしてTrueFavから保存してください。アイコンでパネルを開く設定なら、ツールバーのTrueFavを押してからもう一度保存できます。',
    'To save this page, right-click it and choose TrueFav, or click the TrueFav toolbar icon with the panel shortcut enabled.',
  );
const failed = () => uiText('このページを保存できませんでした。', 'Couldn’t save this page.');
const save = button(
  uiText('このページを保存', 'Save this page'),
  'panel-save',
  async () => {
    save.disabled = true;
    status.textContent = '';
    try {
      // パネルを開いたときのタブを記憶せず、保存操作のたびに閲覧先を確認する。
      const [tab] = await api.tabs.query({ active: true, currentWindow: true });
      if (tab?.id == null || tab.incognito || !safeUrl(tab.url)) {
        status.textContent = unavailable();
        return;
      }
      const result = await api.runtime.sendMessage({
        type: 'truefav:side-panel:save',
        tabId: tab.id,
        windowId: tab.windowId,
        url: tab.url,
      });
      switch (result) {
        case 'saved':
          status.textContent = uiText('リンクを保存しました。', 'Link saved.');
          break;
        case 'social':
          status.textContent = uiText('SNSに保存しました。', 'Saved to social posts.');
          break;
        case 'link-only':
          status.textContent = uiText('リンクだけを保存しました。', 'Only the link was saved.');
          break;
        case 'review':
          status.textContent = uiText(
            '確認画面で保存を完了してください。',
            'Check the confirmation window to finish saving.',
          );
          break;
        case 'unavailable':
          status.textContent = unavailable();
          break;
        default:
          status.textContent = failed();
      }
    } catch {
      status.textContent = failed();
    } finally {
      save.disabled = false;
    }
  },
  'plus',
);

const search = el('input');
search.type = 'search';
search.autocomplete = 'off';
search.placeholder = uiText('保存したリンクを検索', 'Search saved links');
search.setAttribute('aria-label', search.placeholder);
const searchRow = el('div', 'panel-search');
searchRow.append(icon('search'), search);
const modes = el('div', 'panel-modes');
const labels = panelModes();
const modeButtons = (Object.keys(labels) as SidePanelMode[]).map((mode) => {
  const b = button(labels[mode], '', () => setFilters({ mode, tag: filters.tag }));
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
const top = el('div', 'panel-top');
top.append(header, save, status, searchRow, modes);
root.append(top, preferences, quick, heading, list, more);

function link(item: Favorite) {
  const a = el('a', 'panel-item');
  a.href = safeUrl(item.url);
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  const domain = new URL(a.href).hostname.replace(/^www\./, '');
  const network = sidePanelNetwork(item);
  const caption = item.kind === 'post' ? item.text || item.author.name : item.title || item.text;
  const info = el('span', 'item-info');
  const name = el('strong', '', caption || domain);
  name.dir = 'auto';
  info.append(name, el('small', '', network ? networkName(network) + ' · ' + domain : domain));
  const marker = el('span', 'item-icon');
  marker.append(icon(network ? 'link' : 'bookmark'));
  if (network) marker.classList.add('social');
  a.append(marker, info, icon('external'));
  return a;
}

function setFilters(next: SidePanelSettings) {
  filters = normalizeSidePanelSettings(next);
  limit = batch;
  render(true);
}

function render(refreshControls = false) {
  const query = search.value.trim();
  const result = sidePanelCandidates(posts, filters, { query, pinned, limit });
  const { mode, tag, network } = filters;
  if (refreshControls) {
    for (const b of modeButtons) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    controls.update(filters, result);
    current.textContent =
      [network && networkName(network), tag && '#' + tag].filter(Boolean).join(' · ') || filterTitle;
    const oldFocus = quick.contains(document.activeElement) ? document.activeElement?.textContent : undefined;
    quick.replaceChildren(
      ...result.pinned.map((t) => {
        const b = button('#' + t, '', () => setFilters({ ...filters, tag: t === tag ? undefined : t }));
        b.setAttribute('aria-pressed', String(t === tag));
        return b;
      }),
    );
    if (oldFocus)
      Array.from(quick.querySelectorAll('button'))
        .find((b) => b.textContent === oldFocus)
        ?.focus();
  }
  const active = list.contains(document.activeElement)
    ? (document.activeElement as HTMLAnchorElement).href
    : undefined;
  title.textContent = query ? uiText('検索結果', 'Search results') : uiText('最近の保存', 'Recent saves');
  count.textContent = String(result.total);
  list.replaceChildren(...result.items.map(link));
  more.hidden = result.total <= result.items.length;
  if (active)
    Array.from(list.querySelectorAll('a'))
      .find((a) => a.href === active)
      ?.focus({ preventScroll: true });
  if (result.total) return;
  const empty = el('div', 'empty');
  if (query || tag || network) {
    empty.append(
      icon('search'),
      el('strong', '', uiText('条件に合うリンクがありません', 'No matching links')),
      button(uiText('絞り込みを解除', 'Clear filters'), '', () => {
        search.value = '';
        setFilters({ mode });
        search.focus();
      }),
    );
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

let pending = 0;
search.oninput = () => {
  clearTimeout(pending);
  pending = window.setTimeout(() => {
    limit = batch;
    render();
  }, 100);
};
search.onkeydown = (e) => {
  if (e.isComposing) return;
  if (e.key === 'ArrowDown' || e.key === 'Enter') {
    e.preventDefault();
    clearTimeout(pending);
    render();
    const first = list.querySelector('a');
    if (e.key === 'Enter') first?.click();
    else first?.focus();
  }
};
list.onkeydown = (e) => {
  if (!(e.target instanceof HTMLAnchorElement)) return;
  if (e.key === 'Escape') search.focus();
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (e.key === 'ArrowDown')
      ((e.target.nextElementSibling as HTMLElement) || (!more.hidden && more) || e.target).focus();
    else ((e.target.previousElementSibling as HTMLElement) || search).focus();
  }
};

let generation = 0;
async function load() {
  const current = ++generation;
  try {
    const [records, local] = await Promise.all([listLibraryPosts(), shortcuts.load()]);
    if (current !== generation) return;
    posts = records;
    pinned = local.pinned;
    render(true);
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

async function start() {
  // 初回描画前に絞り込みを読み、指定外の保存内容が一瞬見えることも防ぐ。
  try {
    const saved = await api.storage.local.get(filterKey);
    filters = normalizeSidePanelSettings(saved[filterKey]);
  } catch {
    list.replaceChildren(
      el('p', '', uiText('リンクを読み込めませんでした。', 'Couldn’t load links.')),
      button(uiText('再試行', 'Try again'), 'more', start),
    );
    return;
  }
  api.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[filterKey])
      setFilters(normalizeSidePanelSettings(changes[filterKey].newValue));
  });
  addEventListener('storage', (event) => {
    if (event.key === languageKey) location.reload();
  });
  const channel = new BroadcastChannel(libraryShortcutsKey);
  channel.onmessage = load;
  subscribe(load);
  await load();
}
void start();
