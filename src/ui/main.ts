// お気に入り一覧の入口。起動時の流れは末尾の init() からたどれる。
// refresh() は端末のデータを読み直し、render() は画面全体、renderGrid() は検索結果と選択欄を更新する。

import { currentProfile, enterProfile, watchProfile } from './profile-session';
import { profileHeader, showProfiles } from './profile-panel';
import { profileTransferButton } from './profile-transfer';
import { inProfile, mainDatabase } from '../lib/profile-context';
import { migrateCredentials } from '../lib/credential-store';
import { completeProfileLogin, profileLoginPending } from '../lib/profile-accounts';
import { userErrorMessage } from '../lib/user-error';
import { spaceNotice } from './storage-health';
import { artworkCovers } from '../integrations/artwork';
import { articles } from '../integrations/articles';
import { automations } from '../integrations/automation';
import { createJobs } from '../integrations/automation/jobs';
import { browserPlatform } from './app-platform';
import { startFeedChecks } from '../lib/feed-watch';
import { browserFeeds } from '../lib/feed-session';
import { libraryFeatures } from '../integrations/features';
import { createLibraryFeatures } from '../integrations/features/library';
import { cardLayouts } from '../integrations/layouts';
import { appendLayoutSwitch } from '../integrations/layouts/switch';
import { prepareArticle } from '../lib/article-search';
import { relatedItems } from '../lib/bookmark';
import { expiredInTrash, subscribe } from '../lib/client';
import { applicationName, currentLanguage, uiText } from '../lib/i18n';
import { journalMode, journalFilterLabel, journalScope } from '../lib/journal-filter';
import { onlyUntagged, summarizeTags } from '../lib/query';
import type { Favorite, Query } from '../lib/types';
import { takeWebLogin, type WebLogin } from '../lib/web-auth';
import { holdWebLibrary } from '../lib/handoff-cleanup';
import { officialSite } from '../lib/launcher-protocol';
import { sharedDraft } from '../lib/web-share';

import { editBookmark } from './bookmark-editor';
import { mobileActions } from './mobile-actions';
import { editNote } from './note-editor';
import { isNoteUrl } from '../lib/note-url';
import { createCards } from './cards';
import { selectionPinButton } from './selection-pins';
import { createCardPins } from './card-pins';
import { demoArticles, demoPosts } from './demo';
import { createDemoTour } from './demo-tour';
import { action, currentDialog, dialog, toast, toastNode } from './dialogs';
import { button, el, icon, iconButton } from './elements';
import { emptyLibrary } from './empty-library';
import { chooseStartupLibrary, otherLibraryButton, showLauncherFallback } from './library-launcher';
import { webSettingsTab } from '../lib/guide-settings';
import { detailTarget } from '../lib/card-detail-target';
import { isDetailVisit, listenForVisits, type DetailVisit } from '../lib/library-visit';
import { openCardDetail, setupCardDetails } from './card-detail';
import { createShortcutStore } from '../lib/library-shortcuts';
import { findSavedLink } from '../lib/saved-link';
import { createLibraryFilters, pageHeading } from './library-filters';
import { librarySorts } from './library-options';
import { createLibraryGrid } from './library-grid';
import { createLibraryRefresh } from './library-refresh';
import { createLibrarySearch } from './library-search';
import { openDaily } from './daily-dialog';
import { createLibrarySidebar } from './library-sidebar';
import { showSocialStart } from './social-start';
import { offerWebIcons } from './web-icon-settings';
import { isReleasePageOpen, showReleaseNotice } from './release-notice';
import { handoffPage, handoffButton } from './web-handoff';
import {
  isDemo,
  library,
  query,
  sampleBodies,
  selected,
  standaloneDemo,
  web,
  type LibraryView,
} from './library-state';
import { pauseSharingIfNeeded } from './mcp-panel';
import { discardMissingEdits } from './memo-editor';
import { showLibraryGuide, showSettings, type SettingsTab } from './settings';
import { createLibrarySync, offlineLabel } from './library-sync';
import { editTags } from './tag-editor';
import { addFileDialog } from './file-dialog';
import { createTrashView } from './trash';
import { watchWebUpdates } from './web-update';
import './style.css';
import './styles/library-care.css';
import './styles/settings.css';
import './styles/guide-results.css';
import './styles/migration.css';
import { openMigrationLink } from './migration-picker';
import './styles/author-filter.css';

document.documentElement.lang = currentLanguage();
if (currentLanguage() !== 'ja') document.title = applicationName();

if (web) document.documentElement.classList.add('web-app');

// 一覧を描き直すたびに全件を集計しなくて済むよう、前回の配列を覚えておく。
let lastLibrary: Favorite[] | undefined;
let journalCount = 0;
let lastMode: ReturnType<typeof journalMode> | undefined;
let tagSummary = summarizeTags([]);
let scopedSummary = tagSummary;

// 画面の枠は一度だけ作り、検索や同期のたびに中身を入れ替える。
const app = document.querySelector<HTMLDivElement>('#app')!;
const sidebar = el('aside', 'sidebar');
const main = el('main', 'main');
const grid = el('div', 'post-grid');
if (!isDemo) artworkCovers?.watch(grid, renderGrid, toast);
const pageTitle = el('h1', '', uiText('お気に入り一覧', 'Favorites'));
const subTitle = el(
  'p',
  'page-description',
  uiText('あの日の「好き」を、もう一度。', 'Find the things you loved again.'),
);
const batchBar = el('div', 'batch-bar');
batchBar.hidden = true;

// デモでは端末のデータに触れる追加機能を一つも起動しない。
const features = createLibraryFeatures(
  libraryFeatures,
  {
    items: () => library.posts,
    selection: selected,
    dialog,
    refresh: render,
    error: (text) => toast(text, true),
  },
  browserPlatform(),
);

// 追加プロファイルでは個別に設定したバックアップだけを実行する。メインのAI共有は起動しない。
const profileJobs = automations.backups ? [automations.backups] : [];
const jobs = createJobs(isDemo ? [] : inProfile() ? profileJobs : Object.values(automations), () =>
  toast(uiText('自動処理を開始できませんでした。', 'An automatic task could not start.'), true),
);

const cardPins = createCardPins(renderGrid);
let refreshProfileSearch: (() => void) | undefined;
const { refresh, queueRefresh } = createLibraryRefresh({
  readPins: cardPins.read,
  track: features.track,
  render,
  afterRefresh() {
    refreshProfileSearch?.();
    jobs.afterRefresh();
  },
});

// カードの編集画面には、保存後に一覧を更新するための関数を渡す。
const view: LibraryView = { refresh, render, renderGrid };
const refreshDetail = setupCardDetails(view, cardPins.button);
const openBookmark = editBookmark.bind(null, view);
const openTags = editTags.bind(null, view);
const { openTrash, deleteSelected, refreshTrash } = createTrashView(view, sidebar);

const sync = createLibrarySync(() => openSettings('storage'));
const filters = createLibraryFilters(sidebar, render, renderGrid);
const { searchInput, sort, setView, openQuery } = filters;
const navigation = createLibrarySidebar(sidebar, filters, openTrash, features.addSidebarButtons, view);
const search = createLibrarySearch(renderGrid);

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
const cards = createLibraryGrid(grid, cardPins, postCard);

function openSettings(tab: SettingsTab = 'general') {
  if (web) sidebar.classList.remove('open');
  showSettings(view, tab);
}

function unfiltered() {
  return (
    query.kind === 'all' &&
    !query.tags?.length &&
    !query.sourceSite &&
    !query.workTag &&
    !query.author &&
    !query.untagged &&
    journalMode(query) === 'exclude'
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
  if (web && !isDemo) utilities.append(offlineLabel());

  if (isDemo) {
    const demoLabel = el('span', 'demo-label', uiText('デモ', 'Demo'));
    demoLabel.title = uiText(
      '架空のサンプルデータです。変更は保存されません。',
      'Sample data only. Changes won’t be saved.',
    );
    utilities.append(demoLabel);
  }

  utilities.append(sync.syncPill);
  if (!isDemo) profileHeader(utilities, () => openSettings('data'));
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

  navigation.installSidebarToggle(breadcrumbs);
  navigation.installToday(topbar);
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

function buildToolbar() {
  const toolbar = el('div', 'collection-toolbar');
  const left = el('div', 'toolbar-left');
  left.append(cards.resultLabel, selectAll);

  const sortWrap = el('label', 'sort-wrap');
  sortWrap.append(el('span', 'sr-only', uiText('並び順', 'Sort by')));

  sort.setAttribute('aria-label', uiText('並び順', 'Sort by'));
  sort.title = uiText(
    '投稿・公開順では日時が不明なものは最後に表示します',
    'Items without a publication date appear last.',
  );

  for (const [value, label] of librarySorts()) {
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
  navigation.buildSidebar(app, sync.statusPanel, openSettings);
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
    sync.tabNotice,
    buildHeading(),
    search.buildSearchArea(searchInput),
    filters.filterRow,
    buildToolbar(),
    sync.firstSave,
    grid,
    cards.emptyArea,
    cards.loadMoreArea,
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

function render() {
  discardMissingEdits();

  // 保存や削除で一覧が入れ替わったときだけ、関連カードとタグの件数を計算し直す。
  if (lastLibrary !== library.posts) {
    lastLibrary = library.posts;
    tour?.refresh(library.posts);
    search.updateFileOption();
    library.relations = relatedItems(library.posts);
    tagSummary = summarizeTags(library.posts);
    library.groups = tagSummary.groups;
    journalCount = library.posts.reduce((count, post) => (post.daily?.journal ? count + 1 : count), 0);
    lastMode = undefined;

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

  // 編集候補とAIの設定には全件のマイタグを残し、一覧の件数だけを表示範囲に合わせる。
  const mode = journalMode(query);
  if (mode !== lastMode) {
    scopedSummary =
      mode === 'include' || (!journalCount && mode === 'exclude')
        ? tagSummary
        : summarizeTags(journalScope(library.posts, mode));
    lastMode = mode;
  }
  navigation.renderSidebar(scopedSummary, journalCount);
  filters.renderFilters(navigation.shortcuts.save, journalCount > 0);
  sync.renderStatus();
  renderGrid();
}

// 検索の途中では「見つかりませんでした」と表示しない。結果が確定してからカードと選択欄を更新する。
function renderGrid() {
  refreshDetail();
  navigation.shortcuts.update();
  const result = search.run();
  selectAll.disabled = result.waiting;
  if (result.waiting) return cards.showWaiting(result.label, result.clearPrevious);

  if (isDemo)
    for (const btn of subTitle.querySelectorAll('button')) {
      btn.setAttribute('aria-pressed', String(query.text === btn.textContent && unfiltered()));
    }
  if (selected.size) {
    const visible = new Set(result.matches.map((item) => item.id));
    for (const id of selected) if (!visible.has(id)) selected.delete(id);
  }
  cards.showMatches(result.matches, result.queryKey);
  sync.updateFirstSave(!query.text && unfiltered() && result.matches.length === 1 && !selected.size);
  if (!result.matches.length) renderEmptyState(cards.emptyArea);
  renderSelection();
}

function renderEmptyState(emptyArea: HTMLElement) {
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
        addNote: () => editNote(view),
        transfer: () => showLibraryGuide(view, 'transfer'),
        openTrash,
        openSettings,
        otherLibrary: inProfile() ? undefined : otherLibraryButton(),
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
    if (journalCount && journalMode(query) === 'exclude')
      empty.append(
        button(journalFilterLabel('include'), 'button secondary include-journals', () =>
          filters.refine({ journal: 'include' }),
        ),
      );
    emptyArea.append(empty);
  }
}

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
    );
    if (!isDemo) batchBar.append(selectionPinButton(selected, cardPins.pinned, refresh));
    if (!isDemo)
      batchBar.append(profileTransferButton(view, showProfiles, { current: () => currentProfile }));
    batchBar.append(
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
  sync.tabNotice.after(space.notice);
  window.addEventListener('pagehide', search.leavePage);
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) void refresh();
  });

  // インポートや同期では通知が続くため、再読み込みをまとめる。
  subscribe((edits) => {
    space.queue();
    search.resetFiles();
    queueRefresh(edits);
  });

  // 画面を開いたままでも、1分ごととタブの表示が変わったときにゴミ箱の期限を確認する。
  const checkExpiry = () => {
    navigation.today.refresh();
    if (library.trash.some((item) => expiredInTrash(item))) void refresh();
  };
  setInterval(checkExpiry, 60_000);
  jobs.start();
  document.addEventListener('visibilitychange', checkExpiry);
}

// 呼び出した一覧のデータだけで再照合する。表示中の詳細や入力中のダイアログは置き換えない。
function visitDetail(target: DetailVisit) {
  if (!isDetailVisit(target)) return false;
  const item = detailTarget(library.posts, target);
  if (!item) return false;
  openCardDetail(item, view);
  return true;
}

// 拡張のサイドバーや新しいタブから一覧を開く。非同期の読み込み後には編集状態を再確認する。
function watchExtensionVisits() {
  void listenForVisits(async (target) => {
    // 別タブの操作で入力中のフォームを閉じない。
    const busy = () =>
      currentDialog?.open ||
      isReleasePageOpen() ||
      document.querySelector('dialog[open],#truefav-capture-panel');
    if (busy()) return 'busy';
    if (target.kind === 'new-tab-settings') {
      openSettings('advanced');
      const panel = document.querySelector<HTMLDetailsElement>('.side-panel-preferences');
      if (panel) {
        panel.open = true;
        panel.querySelector<HTMLElement>('#new-tab-home-settings')?.focus();
      }
      return 'opened';
    }
    if (target.kind === 'today') return openDaily(view, target.section) ? 'opened' : 'failed';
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
      if (target.kind === 'detail') return visitDetail(target) ? 'opened' : 'missing';
      if (target.kind === 'recover') {
        const found = findSavedLink(library.posts, target.url);
        if (found) openBookmark(found);
        else openBookmark(undefined, [], { url: target.url, title: '', text: '' });
      } else {
        const item = library.posts.find((p) => p.id === target.id);
        if (!item) return 'missing';
        if (target.kind === 'tags') openTags([item.id]);
        else if (item.kind === 'bookmark' && isNoteUrl(item.url)) editNote(view, item);
        else openBookmark(item);
      }
    }
    return 'opened';
  });
}

// Web版は起動直後のリンクに加え、画面を開いたまま届く共有や移行の依頼にも応じる。
function watchWebLinks({ profileLogin, login }: { profileLogin?: WebLogin; login?: WebLogin }) {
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
  } else {
    const tab = webSettingsTab(location.hash);
    if (!tab || location.search || window !== window.top || currentDialog?.open || inProfile()) {
      openMigration();
      return;
    }
    history.replaceState(null, '', location.pathname);
    openSettings(tab);
  }
}

function registerOfflineWorker() {
  return web && navigator.serviceWorker && document.querySelector('link[rel=manifest]')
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
}

async function init() {
  if (inProfile()) {
    if (web && location.origin === officialSite) await holdWebLibrary().catch(() => {});
    if (!(await enterProfile(app))) return;
    buildLayout();
    watchLibrary();
    await refresh();
    if (!library.loadFailed)
      refreshProfileSearch = watchProfile(
        sync.renderStatus,
        (text) => openQuery({ text, sort: 'saved-desc' }),
        (id) => {
          const note = library.posts.find((p) => p.id === id);
          if (note?.kind !== 'bookmark' || !isNoteUrl(note.url) || note.trashedAt || note.deletedAt)
            return false;
          editNote(view, note);
          return true;
        },
        visitDetail,
      );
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

  const registration = registerOfflineWorker();

  // デモはサンプルだけで完結する。端末のライブラリを開く前に処理を終える。
  if (isDemo) return loadDemo();
  if (!automations.mcp) void pauseSharingIfNeeded();

  // 初回の読み込みが長くても、その間に他のタブで保存したカードを見落とさない。
  watchLibrary();
  await refresh();
  if (!library.loadFailed && browserPlatform().supports('socialFeeds'))
    startFeedChecks(browserFeeds, refresh);
  if (!web && !library.loadFailed) watchExtensionVisits();
  if (web && !library.loadFailed && !callback && !unavailable && !location.hash)
    offerWebIcons(main, !library.posts.length);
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

  if (web) watchWebLinks({ profileLogin, login });
  sync.start(login);

  // 認証の戻り先と共有データを処理する前には、再読み込みの操作を出さない。
  void registration?.then((worker) => {
    if (worker) watchWebUpdates(worker, main, !!login);
  });
}

void init();
