// お気に入り一覧の入口。起動時の流れは末尾の init() からたどれる。
// refresh() は端末のデータを読み直し、render() は画面全体、renderGrid() は検索結果と選択欄を更新する。

import { currentProfile, enterProfile, watchProfile } from './profile-session';
import { profileHeader, showProfiles } from './profile-panel';
import { inProfile, mainDatabase } from '../lib/profile-context';
import { migrateCredentials } from '../lib/credential-store';
import { completeProfileLogin, profileLoginPending } from '../lib/profile-accounts';
import { userErrorMessage } from '../lib/user-error';
import { editionLabel } from './edition';
import { spaceNotice } from './storage-health';
import { artworkCovers } from '../integrations/artwork';
import { articles } from '../integrations/articles';
import { automations } from '../integrations/automation';
import { createJobs } from '../integrations/automation/jobs';
import { libraryFeatures } from '../integrations/features';
import { createLibraryFeatures } from '../integrations/features/library';
import { cardLayouts } from '../integrations/layouts';
import { appendLayoutSwitch } from '../integrations/layouts/switch';
import { prepareArticle } from '../lib/article-search';
import { relatedItems } from '../lib/bookmark';
import {
  expiredInTrash,
  getSettings,
  listArticleIndexes,
  listLibraryRecords,
  listRevisitSites,
  loadFileCache,
  readArticleBodies,
  subscribe,
  updateTrash,
} from '../lib/client';
import { createFileSearch, searchableFile } from '../lib/file-search';
import { currentLanguage, uiText } from '../lib/i18n';
import { applyLocalEdits, type LocalEdits } from '../lib/library-edits';
import { createLibraryQuery, onlyUntagged, summarizeTags } from '../lib/query';
import { socialInfo } from '../lib/social';
import { startSync, syncNow, type SyncState } from '../lib/sync';
import type { Favorite, Query } from '../lib/types';
import { takeWebLogin } from '../lib/web-auth';
import { holdWebLibrary } from '../lib/handoff-cleanup';
import { officialSite } from '../lib/launcher-protocol';
import { sharedDraft } from '../lib/web-share';

import { editBookmark } from './bookmark-editor';
import { mobileActions } from './mobile-actions';
import { editNote } from './note-editor';
import { releaseCardImages, retainCovers, type RetainedCovers } from './card-media';
import { releaseCardText } from './card-text';
import { createCards } from './cards';
import { createCardPins } from './card-pins';
import { demoArticles, demoPosts } from './demo';
import { createDemoTour } from './demo-tour';
import { action, currentDialog, dialog, panelUpdates, toast, toastNode } from './dialogs';
import { button, el, guideLink, icon, iconButton, type IconName } from './elements';
import { emptyLibrary } from './empty-library';
import { chooseStartupLibrary, showLauncherFallback } from './library-launcher';
import { listenForVisits } from '../lib/library-visit';
import { createShortcutStore } from '../lib/library-shortcuts';
import { findSavedLink } from '../lib/saved-link';
import { createLibraryShortcuts } from './library-shortcuts';
import { showSocialStart } from './social-start';
import { offerWebIcons } from './web-icon-settings';
import { isReleasePageOpen, showReleaseNotice } from './release-notice';
import { handoffPage, handoffButton } from './web-handoff';
import {
  isDemo,
  library,
  providerNames,
  query,
  resetQuery,
  sampleBodies,
  selected,
  standaloneDemo,
  web,
  type LibraryView,
} from './library-state';
import { pauseSharingIfNeeded } from './mcp-panel';
import { discardMissingEdits } from './memo-editor';
import { showSettings, type SettingsTab } from './settings';
import { connectFromLibrary } from './storage-panel';
import { otherTabInfo, reconnectLabel, syncingLabel, tabGuidance } from './sync-status';
import { editTags } from './tag-editor';
import { addFileDialog } from './file-dialog';
import { createTrashView } from './trash';
import { watchWebUpdates } from './web-update';
import './style.css';
import './styles/settings.css';
import './styles/migration.css';
import { openMigrationLink } from './migration-picker';
import './styles/author-filter.css';

document.documentElement.lang = currentLanguage();
if (currentLanguage() !== 'ja') document.title = uiText('TrueFav — お気に入り一覧', 'TrueFav — Favorites');

if (web) document.documentElement.classList.add('web-app');

// 一覧を描き直すたびに全件を集計しなくて済むよう、前回の配列を覚えておく。
let lastLibrary: Favorite[] | undefined;

let untagged = 0;
let tagLimit = 60;

const searchCache = new WeakMap<Favorite, string>();
const searchLibrary = createLibraryQuery(searchCache);
let refreshSequence = 0;
let queuedRefresh: ReturnType<typeof setTimeout> | undefined;
let queuedEdits: LocalEdits | undefined;
let reading = false;

let pageLimit = 60;
let previousQuery = '';

// 画面の枠は一度だけ作り、検索や同期のたびに中身を入れ替える。
const app = document.querySelector<HTMLDivElement>('#app')!;
const sidebar = el('aside', 'sidebar');
const main = el('main', 'main');

const sideNav = el('nav', 'main-nav');
sideNav.setAttribute('aria-label', uiText('ライブラリ', 'Library'));
const sourceNav = el('nav', 'source-nav');
sourceNav.setAttribute('aria-label', uiText('保存元サイト', 'Sources'));
let showAllSites = false;
const tagsNav = el('nav', 'tags-nav');
tagsNav.setAttribute('aria-label', uiText('マイタグ', 'My tags'));

const grid = el('div', 'post-grid');
if (!isDemo) artworkCovers?.watch(grid, renderGrid, toast);
const emptyArea = el('div', 'empty-area');
const loadMoreArea = el('div', 'load-more-area');
const resultLabel = el('p', 'result-label');
resultLabel.setAttribute('aria-live', 'polite');

const selectAll = button(
  uiText('表示中を選択', 'Select visible'),
  'select-all',
  () => {
    // 画面にあるチェック欄だけを更新する。選択操作では検索もカードの作り直しも不要。
    const checks = grid.querySelectorAll<HTMLInputElement>('.card-checkbox input');
    const clear = [...checks].every((check) => check.checked);
    for (const check of checks) {
      if (clear) selected.delete(check.value);
      else selected.add(check.value);
    }
    reflectSelection();
  },
  'check',
);

const pageTitle = el('h1', '', uiText('お気に入り一覧', 'Favorites'));
const subTitle = el(
  'p',
  'page-description',
  uiText('あの日の「好き」を、もう一度。', 'Find the things you loved again.'),
);

const syncPill = button(
  uiText('この端末に保存', 'On this device'),
  'sync-pill',
  () => {
    // 再接続と明示したときだけGoogleへ移動する。通常の接続状態や別タブの案内は設定を開く。
    if (web && !isDemo && library.sync.needsReconnect && library.sync.provider === 'googledrive') {
      void action(() => connectFromLibrary('googledrive'));
      return;
    }
    openSettings('storage');
  },
  'check',
);
const statusPanel = el('div', 'sidebar-status');
const tabNotice = el('button', 'sync-tab-notice');
const tabNoticeText = el('span');
tabNotice.type = 'button';
tabNotice.hidden = true;
tabNotice.append(icon('cloud'), tabNoticeText, icon('chevron'));
tabNotice.addEventListener('click', () => openSettings('storage'));

const filterRow = el('div', 'filter-row');
const batchBar = el('div', 'batch-bar');
batchBar.hidden = true;

function setView(kind: Query['kind'], filter: { tag?: string; workTag?: Query['workTag'] } = {}) {
  applyQuery({
    text: query.text,
    sort: query.sort,
    kind,
    tags: filter.tag ? [filter.tag] : [],
    workTag: filter.workTag,
  });
}

// 保存した検索や投稿者の一覧を開いたときも、表示中の条件と検索欄を一致させる。
function applyQuery(next: Query) {
  resetQuery();
  Object.assign(query, next);
  searchInput.value = query.text ?? '';
  sort.value = query.sort ?? 'saved-desc';
  selected.clear();
  render();
  sidebar.classList.remove('open');
}

function refine(changes: Partial<Query>) {
  applyQuery({ ...query, ...changes });
}

// 長い一覧の途中から別の一覧を開いた場合も、見出しと絞り込みを最初に見せる。
function openQuery(next: Query) {
  applyQuery(next);
  window.scrollTo(0, 0);
}

function unfiltered() {
  return (
    query.kind === 'all' &&
    !query.tags?.length &&
    !query.sourceSite &&
    !query.workTag &&
    !query.author &&
    !query.untagged
  );
}

function buildSearchExamples() {
  subTitle.classList.add('demo-examples');
  subTitle.append(el('span', '', uiText('検索例', 'Try a search')));
  const lang = currentLanguage();
  const [articleTerm, ...examples] = {
    ja: ['ネルドリップ', '自家焙煎', '表紙', '海辺', '余白 -本棚'],
    en: ['cloth filter', 'coffee', 'sunset', 'watercolor', 'reading -coffee'],
    ko: ['융 필터', '커피', '노을', '수채화', '독서 -커피'],
    'zh-CN': ['绒布滤网', '咖啡', '晚霞', '水彩画', '阅读 -咖啡'],
    'zh-TW': ['絨布濾網', '咖啡', '晚霞', '水彩畫', '閱讀 -咖啡'],
  }[lang];
  for (const term of [
    ...(articles.search ? [articleTerm] : []),
    ...examples,
    'Bluesky',
    'Misskey',
    'Instagram',
    'Facebook',
    'TikTok',
    uiText('ニコニコ動画', 'Niconico Video'),
    uiText('ニコニコ静画', 'Niconico Seiga'),
    ...(lang === 'ja' ? ['作業用BGM', '水彩画'] : []),
    'Mastodon',
    'Threads',
    'Reddit',
  ]) {
    const example = button(term, 'demo-term', () => {
      const clear = query.text === term && unfiltered();

      searchInput.value = query.text = clear ? '' : term;
      setView('all');
    });
    subTitle.append(example);
  }
}

// デモでは端末のデータに触れる追加機能を一つも起動しない。
const features = createLibraryFeatures(isDemo || inProfile() ? {} : libraryFeatures, {
  items: () => library.posts,
  selection: selected,
  dialog,
  refresh: render,
  error: (text) => toast(text, true),
});

const jobs = createJobs(isDemo || inProfile() ? [] : Object.values(automations), () =>
  toast(uiText('自動処理を開始できませんでした。', 'An automatic task could not start.'), true),
);

// カードの編集画面には、保存後に一覧を更新するための関数を渡す。
const view: LibraryView = { refresh, render, renderGrid };
const openBookmark = editBookmark.bind(null, view);
const openTags = editTags.bind(null, view);
const { openTrash, deleteSelected, refreshTrash } = createTrashView(view, sidebar);

const cardPins = createCardPins(renderGrid);
const postCard = createCards({
  view,
  pinButton: cardPins.button,
  renderSelection,
  addCardBadges: features.addCardBadges,
  openBookmark,
  openTags,
  deleteSelected,
  setView,
  filterByWorkTag(workTag) {
    searchInput.value = query.text = '';
    setView('all', { workTag });
  },
  filterByAuthor(author) {
    openQuery({ author, sort: query.sort });
  },
});

function openSettings(tab: SettingsTab = 'general') {
  if (web) sidebar.classList.remove('open');
  showSettings(view, tab);
}

const sort = el('select');

function sidebarTip() {
  if (isDemo) {
    if (!articles.search)
      return uiText('検索する言葉やタグを変えてみてください。', 'Try another search or change the filters.');
    return uiText(
      '「ネルドリップ」で検索。\n記事本文も探せます。',
      'Search for “cloth filter” in saved articles.',
    );
  }

  return web
    ? uiText(
        '気になるページは、\n共有メニューやURLから保存。',
        'Save a link from the share menu or paste its URL.',
      )
    : uiText(
        'ページを右クリックして、\nTrueFavに保存できます。',
        'Right-click a page to save it to TrueFav.',
      );
}

// 初回の画面作成。ここから下の各部品を buildLayout() で組み合わせる。
function buildSidebar() {
  sidebar.id = 'library-sidebar';
  const brand = button(
    'TrueFav',
    'brand',
    () => {
      // 検索条件を初期化しても、入力欄と並び順の表示は自動では戻らない。
      applyQuery({});
    },
    'heart',
  );
  brand.append(el('span', 'brand-dot', '.'));
  sidebar.append(brand, el('p', 'brand-caption', editionLabel()));

  const libraryLabel = el('div', 'section-label', uiText('ライブラリ', 'Library'));
  sidebar.append(libraryLabel, sideNav, shortcuts.section);

  const sitesHeading = el('div', 'tags-heading');
  sitesHeading.append(el('span', 'section-label', uiText('保存元サイト', 'Sources')), icon('link'));
  sidebar.append(sitesHeading, sourceNav);

  const tagsHeading = el('div', 'tags-heading');
  tagsHeading.append(el('span', 'section-label', uiText('マイタグ', 'My tags')), icon('tag'));
  sidebar.append(tagsHeading, tagsNav);

  const sideBottom = el('div', 'sidebar-bottom');
  const tip = el('div', 'sidebar-tip');
  const tipText = el('p', '', sidebarTip());
  if (web && !isDemo) tipText.append(guideLink(uiText('ヘルプ・使い方', 'User guide')));
  tip.append(icon('sparkle'), tipText);

  sideBottom.append(
    tip,
    statusPanel,
    button(
      uiText('設定とデータ管理', 'Settings & data'),
      'settings-button',
      () => openSettings(),
      'settings',
    ),
  );
  sidebar.append(sideBottom);

  // 一覧のサイドバーとChromeのパネルは別々に切り替えられる。表示順とTabキーの順番をそろえる。
  const layoutKey = 'truefav:library:compact-tags';
  const toggle = iconButton(uiText('タグ中心のコンパクト表示', 'Compact tag view'), 'tag', () => {
    const enabled = !sidebar.classList.contains('tag-first');
    setTagLayout(enabled);
    if (!isDemo) {
      try {
        localStorage.setItem(layoutKey, enabled ? '1' : '0');
      } catch {
        /* 書き込み禁止でも表示だけ切り替える。 */
      }
    }
  });
  toggle.classList.add('tag-layout');
  libraryLabel.classList.add('library-heading');
  libraryLabel.append(toggle);
  function setTagLayout(enabled: boolean) {
    sidebar.classList.toggle('tag-first', enabled);
    toggle.setAttribute('aria-pressed', String(enabled));
    if (enabled) libraryLabel.after(tagsHeading, tagsNav);
    else sourceNav.after(tagsHeading, tagsNav);
  }
  try {
    setTagLayout(!isDemo && localStorage.getItem(layoutKey) === '1');
  } catch {
    setTagLayout(false);
  }

  if (web) {
    const veil = button('', 'sidebar-veil', () => sidebar.classList.remove('open'));
    veil.setAttribute('aria-label', uiText('メニューを閉じる', 'Close menu'));
    app.append(veil);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !currentDialog) sidebar.classList.remove('open');
    });
  }
}

// 狭い画面で開くメニューと、広い画面で一覧を広げる設定は独立させる。
function sidebarToggle() {
  const key = 'truefav:library:sidebar-collapsed';
  const toggle = iconButton('', 'sidebar', () => {
    const collapsed = !sidebar.classList.contains('collapsed');
    setCollapsed(collapsed);
    if (isDemo) return;
    try {
      localStorage.setItem(key, collapsed ? '1' : '0');
    } catch {
      // 設定を保存できなくても、この画面では切り替えられる。
    }
  });
  toggle.classList.add('library-sidebar-toggle');
  toggle.setAttribute('aria-controls', sidebar.id);
  function setCollapsed(collapsed: boolean) {
    sidebar.classList.toggle('collapsed', collapsed);
    toggle.setAttribute('aria-expanded', String(!collapsed));
    toggle.title = collapsed
      ? uiText('サイドバーを表示', 'Show sidebar')
      : uiText('サイドバーを隠す', 'Hide sidebar');
    toggle.setAttribute('aria-label', toggle.title);
  }
  try {
    setCollapsed(!isDemo && localStorage.getItem(key) === '1');
  } catch {
    setCollapsed(false);
  }
  return toggle;
}

function buildTopbar() {
  const topbar = el('header', 'topbar');
  const breadcrumbs = el('div', 'breadcrumbs');
  breadcrumbs.append(
    iconButton(uiText('メニューを開く', 'Open menu'), 'menu', () => sidebar.classList.toggle('open')),
    el('span', '', uiText('マイライブラリ', 'My library')),
    icon('chevron'),
    el('span', 'breadcrumb-active', uiText('コレクション', 'Collection')),
  );

  const utilities = el('div', 'topbar-utilities');
  if (web && !isDemo) {
    const offline = el('span', 'offline-label', uiText('オフライン', 'Offline'));
    const update = () => {
      offline.hidden = navigator.onLine !== false;
    };

    window.addEventListener('online', () => {
      update();
      if (!inProfile() && library.sync.provider && library.sync.status !== 'standby')
        void syncNow().catch(() => {});
    });
    window.addEventListener('offline', update);
    update();
    utilities.append(offline);
  }

  if (isDemo) {
    const demoLabel = el('span', 'demo-label', uiText('デモ', 'Demo'));
    demoLabel.title = uiText(
      '架空のサンプルデータです。変更は保存されません。',
      'Sample data only. Changes won’t be saved.',
    );
    utilities.append(demoLabel);
  }

  utilities.append(syncPill);
  if (!isDemo) profileHeader(utilities);
  topbar.append(breadcrumbs, utilities);

  if (isDemo) {
    subTitle.replaceChildren();
    buildSearchExamples();
    const crumb = breadcrumbs.querySelector('.breadcrumb-active')!;
    if (!standaloneDemo) {
      const back = el('a', 'demo-link', uiText('自分のライブラリへ', 'Back to my library'));
      back.href = './index.html';
      breadcrumbs.replaceChildren(breadcrumbs.firstElementChild!, back);
    } else crumb.textContent = uiText('サンプル', 'Sample');
  }

  breadcrumbs.firstElementChild!.after(sidebarToggle());
  return topbar;
}

function buildHeading() {
  const heading = el('div', 'page-heading');
  const headingLeft = el('div');
  headingLeft.append(el('p', 'eyebrow', 'SAVED WITH LOVE'), pageTitle, subTitle);

  const headingActions = el('div', 'heading-actions');
  if (web && articles.search)
    searchInput.placeholder = uiText('本文・メモ・作品タグ・URLで検索', 'Search cards, notes, tags or URLs');

  const addPage = button(uiText('URLを追加', 'Add URL'), 'button primary', () => openBookmark(), 'plus');
  const secondaryAction = isDemo
    ? button(
        uiText('サンプルをリセット', 'Reset demo'),
        'button secondary',
        () => location.reload(),
        'refresh',
      )
    : web && !inProfile()
      ? button(
          uiText('スマホから保存', 'Save from phone'),
          'button secondary',
          () => openSettings('social'),
          'link',
        )
      : button(
          uiText('データを取り込む', 'Import data'),
          'button secondary',
          () => openSettings('data'),
          'upload',
        );

  const actions = [secondaryAction];
  if (!isDemo && !inProfile()) {
    const addFile = button(
      uiText('ファイルを追加', 'Add file'),
      'button secondary add-file',
      () => {
        addFileDialog(view);
      },
      'file',
    );
    actions.push(addFile);
  }
  actions.push(
    button(uiText('メモを追加', 'Add note'), 'button secondary add-note', () => editNote(view), 'memo'),
    addPage,
  );

  for (const btn of actions) {
    btn.title = btn.textContent!;
    btn.setAttribute('aria-label', btn.title);
    headingActions.append(btn);
  }

  heading.append(headingLeft, headingActions);
  return heading;
}

// この画面を開いている間だけの許可。設定・クラウド・バックアップには保存しない。
const fileSearch = createFileSearch({ read: loadFileCache, cache: searchCache, renderGrid });
const useFileData = el('input');
const fileSearchArea = el('div', 'field-hint');
const fileHint = el('div');
const fileWarning = el('div');
let fileResultsSource: Favorite[] | undefined;

function buildSearchArea() {
  const searchArea = el('div', 'search-area');
  const searchWrap = el('label', 'search-wrap');
  searchWrap.append(icon('search'), searchInput);
  const searchHint = el('span', 'search-key', '/');
  searchWrap.append(searchHint);
  searchArea.append(searchWrap);
  if (!isDemo) {
    fileSearchArea.hidden = true;
    const label = el('label', 'revisit-option');
    useFileData.type = 'checkbox';
    useFileData.autocomplete = 'off';
    label.append(useFileData, uiText('ファイルの検索情報も使う', 'Use file search data'));
    fileHint.id = 'file-search-hint';
    fileHint.textContent = uiText(
      'ファイルの検索結果は候補です。検索情報はこの端末だけに残り、本文は保存しません。',
      'File matches are approximate. Search data stays on this device. The original text is not saved.',
    );
    useFileData.setAttribute('aria-describedby', fileHint.id);
    useFileData.addEventListener('change', renderGrid);
    fileWarning.setAttribute('role', 'status');
    fileSearchArea.append(label, fileHint, fileWarning);
    searchArea.append(fileSearchArea);
  }
  return searchArea;
}

function buildToolbar() {
  const toolbar = el('div', 'collection-toolbar');
  const left = el('div', 'toolbar-left');
  left.append(resultLabel, selectAll);

  const sortWrap = el('label', 'sort-wrap');
  sortWrap.append(el('span', 'sr-only', uiText('並び順', 'Sort by')));

  sort.setAttribute('aria-label', uiText('並び順', 'Sort by'));
  sort.title = uiText(
    '投稿・公開順では日時が不明なものは最後に表示します',
    'Items without a publication date appear last.',
  );

  for (const [value, label] of [
    ['saved-desc', uiText('保存が新しい順', 'Recently saved')],
    ['saved-asc', uiText('保存が古い順', 'Oldest saved')],
    ['posted-desc', uiText('投稿・公開が新しい順', 'Newest published')],
    ['posted-asc', uiText('投稿・公開が古い順', 'Oldest published')],
  ]) {
    const option = el('option', '', label);
    option.value = value;
    sort.append(option);
  }

  sort.addEventListener('change', () => {
    query.sort = sort.value as Query['sort'];
    renderGrid();
  });

  sortWrap.append(sort);
  const right = el('div', 'toolbar-right');
  appendLayoutSwitch(right, grid, cardLayouts, isDemo);
  right.append(sortWrap);
  toolbar.append(left, right);
  return toolbar;
}

function buildFooter() {
  const footer = el('footer', 'page-footer');
  footer.append(
    icon('heart'),
    el(
      'span',
      '',
      isDemo
        ? uiText('サンプルです · デモの変更は保存されません', 'Demo · Changes won’t be saved')
        : uiText('あなたの「好き」は、あなたのもの。', 'Your favorites belong to you.'),
    ),
  );

  if (isDemo && !standaloneDemo) {
    const back = el('a', '', uiText('自分のライブラリへ', 'Back to my library'));
    back.href = './index.html';
    footer.append(back);
  }

  return footer;
}

let tour: ReturnType<typeof createDemoTour> | undefined;

function buildLayout() {
  buildSidebar();
  const topbar = buildTopbar();

  const content = el('div', 'content');
  if (isDemo && !standaloneDemo && new URLSearchParams(location.search).get('tour') === '1') {
    tour = createDemoTour(
      (draft) => openBookmark(undefined, [], draft),
      (term) => {
        searchInput.value = query.text = term;
        setView('all');
      },
    );
    content.append(tour.panel);
  }
  content.append(
    tabNotice,
    buildHeading(),
    buildSearchArea(),
    filterRow,
    buildToolbar(),
    grid,
    emptyArea,
    loadMoreArea,
  );
  content.append(buildFooter());

  main.append(topbar, content, batchBar);
  if (web) main.append(mobileActions(searchInput, grid, () => openBookmark(), openTags));
  app.append(sidebar, main, toastNode);

  // 文字を入力しているときは、検索のショートカットより「/」の入力を優先する。
  document.addEventListener('keydown', (event) => {
    if (
      event.key === '/' &&
      !currentDialog &&
      !isReleasePageOpen() &&
      !['INPUT', 'TEXTAREA', 'SELECT'].includes((event.target as HTMLElement).tagName)
    ) {
      event.preventDefault();
      searchInput.focus();
    }
  });
}

const searchInput = el('input');
const shortcuts = createLibraryShortcuts({ apply: openQuery, redraw: renderSidebar });
searchInput.type = 'search';
searchInput.placeholder = !articles.search
  ? uiText(
      '投稿・概要・タイトル・メモ・作品タグ・URLで検索…',
      'Search posts, titles, notes, work tags and URLs…',
    )
  : uiText(
      '投稿・記事本文・概要・タイトル・メモ・作品タグ・URLで検索…',
      'Search posts, articles, notes, work tags and URLs…',
    );
searchInput.setAttribute(
  'aria-label',
  uiText('保存した投稿とブックマークを検索', 'Search saved posts and bookmarks'),
);

searchInput.addEventListener('input', () => {
  query.text = searchInput.value;
  renderGrid();
});

searchInput.title = uiText(
  'pixivやニコニコのタグも検索できます。複数の言葉で絞り込み、-キーワードで除外できます。',
  'Search pixiv and Niconico tags too. Combine words or exclude one with -keyword.',
);

// 一覧が変わったら、操作中の検索欄やメニューの枠は残し、件数や選択肢を更新する。
function renderSidebar() {
  sideNav.replaceChildren();
  const all = button(uiText('お気に入り一覧', 'Favorites'), 'nav-item', () => setView('all'), 'grid');
  all.classList.toggle(
    'active',
    !onlyUntagged(query) && !query.tags?.length && !query.sourceSite && !query.workTag && !query.author,
  );
  all.append(el('span', 'nav-count', library.posts.length.toLocaleString()));

  // 未整理とマイタグは同時には成立しない。保存元と種類は選ぶ順序を問わず維持する。
  const untaggedBtn = button(
    uiText('未整理', 'Untagged'),
    'nav-item',
    () => refine({ untagged: !onlyUntagged(query), tags: [] }),
    'tag',
  );
  untaggedBtn.title = uiText('マイタグが付いていないもの', 'Items without personal tags');
  untaggedBtn.classList.toggle('active', onlyUntagged(query));
  untaggedBtn.setAttribute('aria-pressed', String(onlyUntagged(query)));
  untaggedBtn.append(el('span', 'nav-count', untagged.toLocaleString()));
  sideNav.append(all, untaggedBtn);

  const trashButton = button(uiText('ゴミ箱', 'Trash'), 'nav-item trash-nav', openTrash, 'trash');
  trashButton.append(el('span', 'nav-count', library.trash.length.toLocaleString()));

  features.addSidebarButtons(sideNav, () => sidebar.classList.remove('open'));
  sideNav.append(trashButton);

  // サイト一覧を折りたたんでも、選択中のサイトは見える位置に残す。
  const { sites } = library.groups;
  const tags = shortcuts.order(library.groups.tags);
  sourceNav.replaceChildren();
  const limit = 4;
  const shown = showAllSites ? sites : sites.slice(0, limit);
  if (!showAllSites && query.sourceSite) {
    const active = sites.find((row) => row.tag === query.sourceSite);
    if (active && !shown.includes(active)) shown[limit - 1] = active;
  }

  for (const { tag: site, count } of shown) {
    const btn = button(site, 'source-nav-item', () =>
      refine({ sourceSite: query.sourceSite === site ? undefined : site }),
    );
    btn.title = site;
    btn.append(el('span', 'tag-count', count.toLocaleString()));
    if (query.sourceSite === site) btn.setAttribute('aria-current', 'true');
    sourceNav.append(btn);
  }

  if (sites.length > limit) {
    const more = button(
      showAllSites
        ? uiText('折りたたむ', 'Show less')
        : uiText('ほか', 'Show ') + (sites.length - limit) + uiText('サイトを表示', ' more sites'),
      'source-more',
      () => {
        showAllSites = !showAllSites;
        renderSidebar();
        sourceNav.querySelector<HTMLButtonElement>('.source-more')?.focus({ preventScroll: true });
      },
    );
    more.setAttribute('aria-expanded', String(showAllSites));
    sourceNav.append(more);
  }
  if (!sites.length)
    sourceNav.append(el('p', 'tags-empty', uiText('保存元サイトはありません', 'No sources yet')));

  // マイタグは少しずつ表示する。選択中のタグは件数にかかわらず残す。
  tagsNav.replaceChildren();
  const shownTags = tags.slice(0, tagLimit);
  const activeTag = query.tags?.[0];
  if (activeTag && !shownTags.some((row) => row.tag === activeTag)) {
    const active = tags.find((row) => row.tag === activeTag);
    if (active) shownTags.push(active);
  }

  shownTags.forEach(({ tag, count }, i) => {
    const btn = button(tag, 'tag-nav-item', () =>
      refine({
        tags: query.tags?.includes(tag) ? [] : [tag],
        untagged: false,
      }),
    );
    const dot = el('span', 'tag-dot');
    dot.style.setProperty('--tag-color', ['#e59a83', '#a8ae8b', '#a69fc4', '#86aeb2', '#d5b77c'][i % 5]);
    btn.prepend(dot);
    btn.title = tag;
    btn.append(el('span', 'tag-count', String(count)));
    btn.classList.toggle('active', query.tags?.includes(tag) ?? false);
    tagsNav.append(shortcuts.tagRow(btn, tag));
  });

  if (tags.length > tagLimit)
    tagsNav.append(
      button(uiText('さらにタグを表示', 'Show more tags'), 'source-more', () => {
        tagLimit += 60;
        renderSidebar();
      }),
    );
  if (!tags.length)
    tagsNav.append(
      el('p', 'tags-empty', uiText('タグを付けると\nここに表示されます', 'Your tags will appear here.')),
    );
}

function renderStatus() {
  const other = otherTabInfo(library.sync);
  const hasConflicts = !!library.sync.pendingMemoCount;
  const needsAttention = library.sync.status === 'error' || hasConflicts || !!other?.attention;
  const labels: Record<SyncState['status'], string> = {
    local: uiText('この端末に保存', 'On this device'),
    connecting: uiText('接続しています…', 'Connecting…'),
    syncing: syncingLabel(library.sync),
    connected: library.sync.provider
      ? uiText('{0}に接続済み', 'Connected to {0}', providerNames[library.sync.provider])
      : uiText('ストレージに接続済み', 'Connected'),
    error: library.sync.needsReconnect ? reconnectLabel() : uiText('同期を確認してください', 'Check sync'),
    standby: other?.label ?? uiText('接続状態を確認中…', 'Checking connection…'),
  };

  if (hasConflicts && library.sync.status === 'connected') {
    labels.connected = uiText('メモの確認が必要です', 'Review conflicting notes');
  }
  tabNotice.hidden = !other || isDemo;
  tabNotice.classList.toggle('sync-error', !!other?.attention);
  tabNoticeText.replaceChildren(...(other && !isDemo ? tabGuidance(other) : []));
  syncPill.replaceChildren(
    icon(library.sync.status === 'local' || library.sync.otherTab === 'local' ? 'check' : 'cloud'),
    el('span', '', isDemo ? uiText('デモライブラリ', 'Demo library') : labels[library.sync.status]),
  );
  syncPill.classList.toggle('sync-error', needsAttention);

  const local = library.sync.status === 'local';
  statusPanel.replaceChildren();
  const row = el('div', 'status-heading');
  row.append(
    el('span', `status-dot${needsAttention ? ' warning' : ''}`),
    el(
      'strong',
      '',
      isDemo
        ? uiText('プレビュー中', 'Preview')
        : local
          ? uiText('ローカルに保存中', 'Saved locally')
          : labels[library.sync.status],
    ),
  );
  statusPanel.append(
    row,
    el(
      'p',
      other && !isDemo ? 'sync-tab-action' : '',
      isDemo
        ? uiText('架空のデータで試せます', 'Try it with sample data')
        : other
          ? other.action
          : needsAttention
            ? uiText('クリックして接続を確認', 'Check connection')
            : local
              ? uiText('あなたのブラウザに保存します', 'Stored in this browser')
              : uiText('この画面を開いている間に同期', 'Syncs while open'),
    ),
  );

  statusPanel.onclick = () => openSettings('storage');
  statusPanel.tabIndex = 0;
  statusPanel.setAttribute('role', 'button');
  statusPanel.setAttribute('aria-label', uiText('保存先の設定を開く', 'Open storage settings'));
  statusPanel.onkeydown = (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openSettings('storage');
    }
  };

  panelUpdates.sync?.();
  panelUpdates.protection?.();
}

function renderFilters() {
  filterRow.replaceChildren();
  const kinds = el('div', 'kind-filters');
  filterRow.append(kinds);
  const filters: Array<[Query['kind'], string, IconName?]> = [
    ['all', uiText('すべて', 'All')],
    ['articles', uiText('記事', 'Articles'), 'memo'],
    ['files', uiText('ファイル', 'Files'), 'file'],
    ['image', uiText('画像', 'Images'), 'image'],
    ['video', uiText('動画', 'Videos'), 'play'],
    ['links', uiText('リンクあり', 'Links'), 'link'],
    ['text', uiText('テキスト', 'Text'), 'text'],
  ];

  for (const [kind, label, name] of filters) {
    const btn = button(label, 'filter-chip', () => refine({ kind }), name);

    if (kind === 'articles')
      btn.title = uiText(
        'noteの記事や、検索用に記事本文を保存したWebページ',
        'Articles on note.com and pages with saved article text',
      );
    if (kind === 'files')
      btn.title = uiText('クラウドのファイルリンクと端末のファイル', 'Cloud file links and local files');
    if (kind === 'image')
      btn.title = uiText(
        '画像を添付したカード、画像付きのX投稿、pixivのイラスト・マンガ、ニコニコ静画、TikTokの写真、Instagramの通常投稿',
        'Cards with images, illustrated posts, pixiv art and manga, Niconico Seiga and photo posts',
      );
    if (kind === 'video')
      btn.title = uiText(
        '動画付きのX投稿、YouTube、ニコニコ動画、TikTokの動画、Instagramのリール・動画',
        'Video posts, YouTube, Niconico Video, TikTok and Instagram Reels',
      );
    if (kind === 'links')
      btn.title = uiText(
        '本文や説明文に別のリンクがある投稿・動画',
        'Posts or videos containing another link',
      );
    if (kind === 'text')
      btn.title = uiText('画像・動画・リンクのない投稿、pixivの小説', 'Text-only posts and pixiv novels');

    btn.classList.toggle('active', query.kind === kind);
    btn.setAttribute('aria-pressed', String(query.kind === kind));
    kinds.append(btn);
  }

  // 一つずつ解除できるようにする。長い条件名でも他のボタンは見失わない。
  if (onlyUntagged(query)) {
    const current = button(
      uiText('未整理', 'Untagged'),
      'filter-chip selected-tag selected-untagged',
      () => refine({ untagged: false }),
      'close',
    );
    current.title = uiText('未整理の絞り込みを解除', 'Clear untagged filter');
    filterRow.append(current);
  }
  if (query.author) {
    const current = button(
      query.author.label,
      'filter-chip selected-tag selected-author',
      () => refine({ author: undefined }),
      'close',
    );
    current.title = uiText('投稿者の絞り込みを解除', 'Clear author filter');
    filterRow.append(current);
  }
  if (query.tags?.length) {
    const current = button(query.tags[0], 'filter-chip selected-tag', () => refine({ tags: [] }), 'close');
    current.title = uiText('タグの絞り込みを解除', 'Clear tag filter');
    filterRow.append(current);
  }

  if (query.sourceSite) {
    const current = button(
      query.sourceSite,
      'filter-chip selected-tag selected-site',
      () => refine({ sourceSite: undefined }),
      'close',
    );
    current.title = uiText('保存元サイトの絞り込みを解除', 'Clear source filter');
    filterRow.append(current);
  }

  if (query.workTag) {
    const site = socialInfo[query.workTag.site].name;
    const current = button(
      site + ' #' + query.workTag.name,
      'filter-chip selected-tag',
      () => refine({ workTag: undefined }),
      'close',
    );
    current.title = site + uiText('のタグによる絞り込みを解除', ' · Clear tag filter');
    filterRow.append(current);
  }
  filterRow.append(shortcuts.save);

  // スマホで条件を呼び出したときも、選択中の種類を横スクロールの外に残さない。
  if (web && query.kind !== 'all' && kinds.scrollWidth > kinds.clientWidth) {
    const active = kinds.querySelector('.active')?.getBoundingClientRect();
    const row = kinds.getBoundingClientRect();
    if (active && active.right > row.right)
      kinds.scrollLeft = active.left - row.left - (row.width - active.width) / 2;
  }
}

function pageHeading() {
  if (query.author) return uiText('{0}の保存済み投稿', 'Saved items by {0}', query.author.label);
  if (query.sourceSite) return query.sourceSite + uiText('の保存一覧', ' · Saved items');
  if (query.tags?.[0]) return uiText('{0}の保存一覧', 'Saved under {0}', query.tags[0]);
  if (onlyUntagged(query)) return uiText('未整理', 'Untagged');
  return uiText('お気に入り一覧', 'Favorites');
}

function render() {
  discardMissingEdits();

  // 保存や削除で一覧が入れ替わったときだけ、関連カードとタグの件数を計算し直す。
  if (lastLibrary !== library.posts) {
    lastLibrary = library.posts;
    tour?.refresh(library.posts);
    fileSearchArea.hidden = !library.posts.some(searchableFile);
    if (fileSearchArea.hidden) useFileData.checked = false;
    library.relations = relatedItems(library.posts);
    const summary = summarizeTags(library.posts);
    library.groups = summary.groups;
    untagged = summary.untagged;

    if (selected.size) {
      const ids = new Set(library.posts.map((p) => p.id));
      for (const id of selected) if (!ids.has(id)) selected.delete(id);
    }
  }

  refreshTrash();
  pageTitle.textContent = pageHeading();
  if (!isDemo)
    subTitle.textContent = onlyUntagged(query)
      ? uiText('小さなタグで、見つけやすく。', 'Add tags to find things faster.')
      : uiText('あの日の「好き」を、もう一度。', 'Find the things you loved again.');

  renderSidebar();
  renderFilters();
  renderStatus();
  renderGrid();
}

// 本文検索がある版だけ、一覧の表示前に検索結果を待つ。
const waitingForArticleSearch = articles.search?.({
  library,
  cache: searchCache,
  read: isDemo ? async (ids) => ids.map((id) => sampleBodies.get(id)) : readArticleBodies,
  renderGrid,
  onError() {
    toast(
      uiText(
        '記事本文を読み込めなかったため、概要や投稿から検索しました。',
        'Couldn’t read saved articles. Showing matches from summaries and posts.',
      ),
      true,
    );
  },
});

function renderGrid() {
  shortcuts.update();
  const includeFiles = !isDemo && !library.loadFailed && useFileData.checked;
  fileHint.hidden = !includeFiles;
  const searchingFiles = fileSearch.waiting(library.posts, query, includeFiles, library.indexes);
  const searchingArticles = waitingForArticleSearch?.(query, includeFiles);
  fileWarning.textContent =
    !searchingFiles && fileSearch.incomplete
      ? uiText('一部のファイルの検索情報を読み取れませんでした。', 'Some file search data could not be read.')
      : '';
  if (searchingFiles || searchingArticles) {
    // 削除・再登録や検索許可の取り消し後は、次の検索を待つ間にも以前の一致を表示しない。
    if (fileResultsSource && (!includeFiles || fileResultsSource !== library.posts)) {
      releaseCardImages(grid);
      releaseCardText(grid, true);
      grid.replaceChildren();
      emptyArea.replaceChildren();
      fileResultsSource = undefined;
    }
    resultLabel.textContent = searchingFiles
      ? uiText('ファイルの検索情報を確認中…', 'Checking file search data…')
      : uiText('本文を検索中…', 'Searching articles…');
    selectAll.disabled = true;
    loadMoreArea.replaceChildren();
    grid.setAttribute('aria-busy', 'true');
    return;
  }

  selectAll.disabled = false;
  grid.removeAttribute('aria-busy');

  if (isDemo)
    for (const btn of subTitle.querySelectorAll('button')) {
      btn.setAttribute('aria-pressed', String(query.text === btn.textContent && unfiltered()));
    }

  // 絞り込みや並び順を変えたら先頭の60件に戻す。選択操作では表示件数を保つ。
  const queryKey = JSON.stringify([query, includeFiles]);
  releaseCardText(grid, queryKey !== previousQuery);
  if (queryKey !== previousQuery) {
    pageLimit = 60;
    previousQuery = queryKey;
  }

  const visible = cardPins.order(
    searchLibrary(library.posts, query, library.bodyHits, library.indexes, fileSearch.matches),
  );
  fileResultsSource = includeFiles ? library.posts : undefined;
  resultLabel.replaceChildren(
    el('strong', '', visible.length.toLocaleString()),
    document.createTextNode(uiText(' 件', visible.length === 1 ? ' result' : ' results')),
  );
  grid.classList.toggle('demo-pair', isDemo && visible.length === 2);

  // カードを並べ直しても、編集中のメモにそのまま入力できるようにする。
  const focusedMemo = grid.querySelector<HTMLTextAreaElement>('.memo-editor textarea:focus');
  const task = grid.querySelector<HTMLInputElement>('.markdown-task input[data-task-offset]:focus');
  const taskBody = task?.closest('.markdown-body')?.id;
  const retained = retainCovers(grid);
  try {
    releaseCardImages(grid);
    grid.replaceChildren();
    emptyArea.replaceChildren();
    appendCards(visible, 0, pageLimit, retained);
  } finally {
    retained.release();
  }
  if (focusedMemo?.isConnected) focusedMemo.focus({ preventScroll: true });
  // チェックの保存でカードを描き直しても、続けてSpaceやTabで操作できるようにする。
  if (task && taskBody) {
    const target = document
      .getElementById(taskBody)
      ?.querySelector<HTMLInputElement>(`input[data-task-offset="${Number(task.dataset.taskOffset)}"]`);
    if (target && target.getAttribute('aria-label') === task.getAttribute('aria-label'))
      target.focus({ preventScroll: true });
  }

  renderPagination(visible);
  if (!visible.length) renderEmptyState();
  renderSelection();
}

function appendCards(visible: Favorite[], start: number, end: number, retained?: RetainedCovers) {
  // 通常の段組みでは先頭の数件が縦に並ぶため、複数のピンだけ先に横方向へ並べる。
  let pinned = grid.querySelector<HTMLElement>('.pinned-cards');
  if (!start && visible.length > 1 && cardPins.has(visible[1].id)) {
    pinned = el('div', 'pinned-cards');
    grid.append(pinned);
  }
  for (let i = start; i < Math.min(end, visible.length); i++) {
    const container = pinned && cardPins.has(visible[i].id) ? pinned : grid;
    container.append(postCard(visible[i], false, retained));
  }
}

function renderPagination(visible: Favorite[]) {
  const count = visible.length;
  loadMoreArea.replaceChildren();
  resultLabel.querySelector('.shown-count')?.remove();
  if (count > pageLimit) {
    resultLabel.append(el('span', 'shown-count', uiText('（{0}件を表示）', ' ({0} shown)', pageLimit)));
    loadMoreArea.append(
      button(
        uiText('さらに60件を表示', 'Show 60 more'),
        'button secondary',
        () => {
          // すでに並べたカードには触れず、同じ結果から次の60件だけを追加する。
          appendCards(visible, pageLimit, pageLimit + 60);
          pageLimit += 60;
          renderPagination(visible);
        },
        'plus',
      ),
    );
  }
}

function renderEmptyState() {
  if (!library.posts.length && isDemo) {
    const empty = el('div', 'search-empty');
    empty.append(
      el('h2', '', uiText('サンプルは空です', 'The demo is empty')),
      button(
        uiText('最初の状態に戻す', 'Reset demo'),
        'button secondary',
        () => location.reload(),
        'refresh',
      ),
    );
    emptyArea.append(empty);
  } else if (!library.posts.length && currentProfile && !library.loadFailed && !library.trash.length) {
    const first = el('div', 'empty-state profile-empty');
    first.append(
      icon('profile'),
      el('h2', '', currentProfile.descriptor.name),
      button(uiText('メモを追加', 'Add note'), 'button secondary', () => editNote(view), 'memo'),
      button(uiText('URLを追加', 'Add URL'), 'button primary', () => openBookmark(), 'plus'),
    );
    emptyArea.append(first);
  } else if (!library.posts.length) {
    emptyArea.append(
      emptyLibrary({
        web,
        loadFailed: library.loadFailed,
        trashCount: library.trash.length,
        addBookmark: () => openBookmark(),
        openTrash,
        openSettings,
        handoff: inProfile()
          ? undefined
          : handoffButton(view, (provider) => showSettings(view, 'storage', provider)),
      }),
    );
  } else {
    const empty = el('div', 'search-empty');
    empty.append(
      icon('search'),
      el('h2', '', uiText('見つかりませんでした', 'No results')),
      el(
        'p',
        '',
        uiText('検索する言葉やタグを変えてみてください。', 'Try another search or change the filters.'),
      ),
      button(uiText('絞り込みをクリア', 'Clear filters'), 'button secondary', () => {
        searchInput.value = query.text = '';
        setView('all');
      }),
    );
    emptyArea.append(empty);
  }
}

function reflectSelection() {
  for (const check of grid.querySelectorAll<HTMLInputElement>('.card-checkbox input')) {
    check.checked = selected.has(check.value);
    check.closest('.post-card')?.classList.toggle('selected', check.checked);
  }
  renderSelection();
}

function renderSelection() {
  batchBar.replaceChildren();
  batchBar.hidden = selected.size === 0;
  if (selected.size) {
    batchBar.append(
      iconButton(uiText('選択を解除', 'Clear selection'), 'close', () => {
        selected.clear();
        reflectSelection();
      }),
      el('strong', '', uiText('{0}件を選択中', '{0} selected', selected.size)),
      button(
        uiText('タグを編集', 'Edit tags'),
        'button primary small',
        () => openTags([...selected], true),
        'tag',
      ),
      button(
        uiText('削除', 'Move to trash'),
        'button danger-quiet small',
        () => void deleteSelected([...selected]),
        'trash',
      ),
    );
  }
  if (selected.size) features.addSelectionButtons(batchBar);
}

// 全件を読み込むときはカードと索引、設定をそろえてから表示に渡す。
async function readLibrary(sequence: number) {
  const [items, lookup, preferences, sites] = await Promise.all([
    listLibraryRecords(),
    listArticleIndexes(),
    getSettings(),
    listRevisitSites(),
    cardPins.read(),
  ]);

  if (sequence !== refreshSequence) return false;

  // ゴミ箱の期限切れを先に反映する。処理中に次の読み込みが始まった場合はそちらに任せる。
  const expired = items.filter((p) => expiredInTrash(p));
  if (expired.length) {
    await updateTrash(expired, 'expire');
    if (sequence !== refreshSequence) return false;
  }

  // 一覧とゴミ箱を分け、検索用の索引からも非表示のカードを外す。
  library.posts = items.filter((item) => !item.deletedAt && !item.trashedAt);
  library.trash = items.filter((item) => item.trashedAt && !item.deletedAt && !expiredInTrash(item));

  for (const item of items) if (item.trashedAt || item.deletedAt) lookup.delete(item.id);
  library.indexes = lookup;

  library.settings = preferences;
  library.revisitSites = sites;

  return true;
}

// 端末データの読み込みが重なったときは、最後に要求した結果だけを反映する。
async function refresh() {
  if (isDemo) return;

  // 同じ画面で保存したとき、変更通知の直後に編集画面からも再読み込みが来る。
  // ここまでの変更は今回の読み込みに含まれるので、通知側の重複を取り消す。
  const edits = queuedEdits;
  queuedEdits = undefined;
  clearTimeout(queuedRefresh);
  queuedRefresh = undefined;
  const sequence = ++refreshSequence;
  try {
    // 編集前の版を照合でき、ほかの通知や取得処理と重ならなかったときだけ差し替える。
    const updated =
      edits && !library.loadFailed && !reading && !library.trash.some((item) => expiredInTrash(item))
        ? applyLocalEdits(library.posts, edits)
        : undefined;
    if (updated) {
      library.posts = updated;
    } else {
      reading = true;
      if (!(await readLibrary(sequence))) return;
    }
    features.track();

    // 同じ検索語でも、取り込んだ記事本文が変わっているかもしれない。
    library.searched = '';
    library.loadFailed = false;
    render();

    jobs.afterRefresh();
  } catch (error) {
    if (sequence !== refreshSequence) return;

    library.loadFailed = true;
    render();
    toast(
      userErrorMessage(error, uiText('データを読み込めませんでした', 'Couldn’t load your library')),
      true,
    );
  } finally {
    if (sequence === refreshSequence) reading = false;
  }
}

function readShare() {
  if (!web || isDemo || !location.hash.startsWith('#share=')) return;

  // 再読み込みで同じ共有画面が開かないよう、受け取った内容をアドレス欄から外す。
  const hash = location.hash;
  history.replaceState(null, '', location.pathname + location.search);

  try {
    const draft = sharedDraft(hash);
    if (!draft) return;

    const expanded = document.querySelector<HTMLDialogElement>('.markdown-workspace[open]');
    if (
      (currentDialog?.open || expanded) &&
      !window.confirm(
        uiText(
          '編集中の内容を閉じて、共有されたリンクを開きますか？',
          'Discard your current edits and open the shared link?',
        ),
      )
    )
      return;

    expanded?.querySelector<HTMLButtonElement>('.markdown-shrink')?.click();
    openBookmark(undefined, [], draft);
  } catch (error) {
    toast(
      userErrorMessage(
        error,
        uiText(
          '共有するURLを1件選んでください。HTTPまたはHTTPSのリンクを保存できます。',
          'Share one HTTP or HTTPS link at a time.',
        ),
      ),
      true,
    );
  }
}

async function loadDemo() {
  library.posts = demoPosts();

  if (!articles.search) return render();

  for (const post of library.posts) {
    const text = demoArticles.get(post.url);
    if (!text) continue;

    const { index, body } = await prepareArticle(post.id, { text, truncated: false });
    library.indexes.set(post.id, index);
    sampleBodies.set(post.id, body);
  }

  render();
}

function watchLibrary() {
  cardPins.start();
  const space = spaceNotice(() => openSettings('general'));
  tabNotice.after(space.notice);
  window.addEventListener('pagehide', () => {
    useFileData.checked = false;
    fileSearch.reset();
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) void refresh();
  });

  // インポートや同期では通知が続くため、再読み込みをまとめる。
  subscribe((edits) => {
    space.queue();
    fileSearch.reset();
    if (queuedRefresh) {
      // 複数の通知が届いた場合は、同期や他タブでの変更も含めて読み直す。
      queuedEdits = undefined;
      return;
    }
    queuedEdits = edits;
    queuedRefresh = setTimeout(() => void refresh(), 120);
  });

  // 画面を開いたままでも、1分ごととタブの表示が変わったときにゴミ箱の期限を確認する。
  const checkExpiry = () => {
    if (library.trash.some((item) => expiredInTrash(item))) void refresh();
  };
  setInterval(checkExpiry, 60_000);
  jobs.start();
  document.addEventListener('visibilitychange', checkExpiry);
}

async function init() {
  if (inProfile()) {
    if (web && location.origin === officialSite) await holdWebLibrary().catch(() => {});
    if (!(await enterProfile(app))) return;
    buildLayout();
    watchLibrary();
    await refresh();
    if (!library.loadFailed) watchProfile(renderStatus);
    return;
  }
  if (web && !isDemo && handoffPage(app)) return;
  // 認証の戻り先や共有リンクはURLを消す前に区別し、そのままWeb版で処理する。
  const unavailable = web && !isDemo && (await chooseStartupLibrary(app));
  if (web && !isDemo && location.origin === officialSite) {
    // ロックを許可しない環境でも、通常の一覧は開く。容量解放側ではロックを必須にする。
    await holdWebLibrary().catch(() => {});
  }
  const callback = web && !isDemo ? takeWebLogin() : undefined;
  // 認証結果をURLから外してから旧版の接続情報を保護する。端末の一覧は単独で開ける。
  if (!isDemo) {
    try {
      await migrateCredentials(await mainDatabase());
    } catch (error) {
      toast(
        userErrorMessage(
          error,
          uiText('保存先の認証情報を保護できませんでした。', 'Could not protect saved credentials.'),
        ),
        true,
      );
    }
  }
  const profileLogin = profileLoginPending(callback) ? callback : undefined;
  const login = profileLogin ? undefined : callback;
  buildLayout();

  const registration =
    web && navigator.serviceWorker && document.querySelector('link[rel=manifest]')
      ? navigator.serviceWorker
          .register('./sw.js', { scope: './', updateViaCache: 'none' })
          .catch(() =>
            toast(
              uiText(
                'オフライン起動の準備ができませんでした。オンラインで再読み込みしてください。',
                'Offline setup failed. Reload while online.',
              ),
              true,
            ),
          )
      : undefined;

  // デモはサンプルだけで完結する。端末のライブラリを開く前に処理を終える。
  if (isDemo) return loadDemo();
  if (!automations.mcp) void pauseSharingIfNeeded();

  // 初回の読み込みが長くても、その間に他のタブで保存したカードを見落とさない。
  watchLibrary();
  await refresh();
  if (!web && !library.loadFailed) {
    void listenForVisits(async (target) => {
      // 別タブの操作で入力中のフォームを閉じない。
      const busy = () =>
        currentDialog?.open || isReleasePageOpen() || document.querySelector('.markdown-workspace[open]');
      if (busy()) return 'busy';
      if (target.kind === 'lookup') {
        openQuery({ text: target.text, sort: 'saved-desc' });
      } else if (target.kind === 'search') {
        const saved = (await createShortcutStore(false).load()).searches.find((s) => s.id === target.id);
        if (!saved) return 'missing';
        if (busy()) return 'busy';
        openQuery(saved.query);
      } else {
        await refresh();
        if (busy()) return 'busy';
        if (library.loadFailed) return 'failed';
        if (target.kind === 'recover') {
          const found = findSavedLink(library.posts, target.url);
          if (found) openBookmark(found);
          else openBookmark(undefined, [], { url: target.url, title: '', text: '' });
        } else {
          const item = library.posts.find((p) => p.id === target.id);
          if (!item) return 'missing';
          if (target.kind === 'tags') openTags([item.id]);
          else openBookmark(item);
        }
      }
      return 'opened';
    });
  }
  if (web && !library.loadFailed && !callback && !unavailable && !location.hash) offerWebIcons(main);
  if (!web && !library.loadFailed)
    void showSocialStart(main).catch(() => {
      // SNSの初回案内を出せない環境でも、一覧と通常の設定は利用できる。
    });
  if (unavailable) void showLauncherFallback(main, openSettings);
  else if (!callback)
    void showReleaseNotice(main, openSettings).catch(() => {
      // 案内の既読状態が読めない場合も、通常の一覧と同期は利用できる。
    });
  if (!library.loadFailed) features.start();

  if (web) {
    readShare();
    window.addEventListener('hashchange', readShare);
    const openMigration = () => {
      if (!isDemo && !currentDialog?.open) openMigrationLink(() => openSettings('data'));
    };
    window.addEventListener('hashchange', openMigration);
    if (profileLogin)
      void action(async () => {
        await completeProfileLogin(profileLogin);
        await showProfiles();
      });
    else if (login) openSettings('storage');
    else if (location.hash === '#phone-setup' && !currentDialog?.open) {
      // 使い方ガイドから設定画面に直接案内する。再読込時には一覧に戻す。
      history.replaceState(null, '', location.pathname + location.search);
      openSettings('social');
    } else openMigration();
  }

  // 同期が始められなくても、先に読み込んだ端末内のカードは使える。
  try {
    startSync((next) => {
      const progressOnly = library.sync.status === 'syncing' && next.status === 'syncing' && next.progress;
      library.sync = next;
      // 件数の更新では、設定全体の再描画や保護状態の再集計を繰り返さない。
      if (progressOnly && !isDemo) {
        const label = syncingLabel(next);
        for (const node of [
          syncPill.querySelector('span'),
          statusPanel.querySelector('.status-heading strong'),
        ])
          if (node && node.textContent !== label) node.textContent = label;
        panelUpdates.syncProgress?.();
        return;
      }
      renderStatus();
    }, login);
  } catch (error) {
    library.sync = {
      status: 'error',
      message: userErrorMessage(error, uiText('同期を開始できませんでした', 'Couldn’t start sync')),
    };
    renderStatus();
  }

  // 認証の戻り先と共有データを処理する前には、再読み込みの操作を出さない。
  void registration?.then((worker) => {
    if (worker) watchWebUpdates(worker, main, !!login);
  });
}

void init();
