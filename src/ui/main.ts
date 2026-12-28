// お気に入り一覧の入口。起動時の流れは末尾の init() からたどれる。
// refresh() は端末のデータを読み直し、render() は画面全体、renderGrid() は検索結果と選択欄を更新する。

import { currentProfile, enterProfile, watchProfile } from './profile-session';
import { profileHeader, showProfiles } from './profile-panel';
import { inProfile, mainDatabase } from '../lib/profile-context';
import { migrateCredentials } from '../lib/credential-store';
import { profileLoginPending } from '../lib/profile-accounts';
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
import { takeWebLogin } from '../lib/web-auth';
import { holdWebLibrary } from '../lib/handoff-cleanup';
import { officialSite } from '../lib/launcher-protocol';
import { editBookmark } from './bookmark-editor';
import { mobileActions } from './mobile-actions';
import { editNote } from './note-editor';
import { isNoteUrl } from '../lib/note-url';
import { createCards } from './cards';
import { createCardPins } from './card-pins';
import { demoArticles, demoPosts, demoSearchExamples } from './demo';
import { createDemoTour } from './demo-tour';
import { createStyleDemo } from './demo-style-view';
import { action, currentDialog, dialog, toast, toastNode } from './dialogs';
import { button, el, helpPath, icon, iconButton } from './elements';
import { createOnboarding } from './onboarding';
import { readFirstSave } from '../lib/onboarding-store';
import { recordPersonalSave } from '../lib/onboarding';
import { syncGuidance } from './sync-guidance';
import { openDaily } from './daily-dialog';
import { emptyLibrary } from './empty-library';
import { chooseStartupLibrary, otherLibraryButton, showLauncherFallback } from './library-launcher';
import { setupCardDetails } from './card-detail';
import { createLibraryFilters, pageHeading } from './library-filters';
import { librarySorts } from './library-options';
import { createLibraryGrid } from './library-grid';
import { createListPosition } from './library-position';
import { createLibraryRefresh } from './library-refresh';
import { createLibrarySearch } from './library-search';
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
import { webNotifications } from './web-notifications';
import { editTags } from './tag-editor';
import { addFileDialog } from './file-dialog';
import { createTrashView } from './trash';
import { watchWebUpdates } from './web-update';
import { createLibrarySelection } from './library-selection';
import { createLibraryVisits, registerOfflineWorker } from './library-visits';
import './style.css';
import './styles/library-care.css';
import './styles/settings.css';
import './styles/guide-results.css';
import './styles/migration.css';
import './styles/author-filter.css';
import './styles/onboarding.css';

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
let layoutSwitch: ReturnType<typeof appendLayoutSwitch>;
if (!isDemo) artworkCovers?.watch(grid, renderGrid, toast);
const pageTitle = el('h1', '', uiText('お気に入り一覧', 'Favorites'));
const subTitle = el(
  'p',
  'page-description',
  uiText('あの日の「好き」を、もう一度。', 'Find the things you loved again.'),
);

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
    if (intro && !checkedFirstSave && library.posts.length) {
      checkedFirstSave = true;
      void readFirstSave().then((saved) => {
        if (!saved) return;
        recordPersonalSave();
        updateIntro();
      });
    }
    refreshProfileSearch?.();
    notices?.refresh();
    jobs.afterRefresh();
  },
});

// カードの編集画面には、保存後に一覧を更新するための関数を渡す。
const view: LibraryView = { refresh, render, renderGrid };
const refreshDetail = setupCardDetails(view, cardPins.button);
const openBookmark = editBookmark.bind(null, view);
const openTags = editTags.bind(null, view);
const { openTrash, deleteSelected, refreshTrash } = createTrashView(view, sidebar);

const notices = isDemo || inProfile() ? undefined : webNotifications(view, !!automations.mcp);
const sync = createLibrarySync(() => openSettings('storage'), notices?.syncAttention, updateIntro);
const filters = createLibraryFilters(sidebar, render, renderGrid);
const { searchInput, sort, setView, openQuery } = filters;
const styleDemo =
  isDemo && web
    ? createStyleDemo((next) => {
        filters.applyQuery(next);
        // 小さな画面でも、絞り込まれたカードと検索条件を一緒に見せる。
        pageTitle.scrollIntoView({ block: 'start' });
      })
    : undefined;
// 用途別デモには専用のカードと案内があるので、通常デモの検索例は出さない。
const demoExamples = isDemo && !styleDemo ? demoSearchExamples(!!articles.search) : undefined;
const navigation = createLibrarySidebar(sidebar, filters, openTrash, features.addSidebarButtons, view);
const search = createLibrarySearch(renderGrid);

const { selectAll, batchBar, renderSelection } = createLibrarySelection(
  view,
  grid,
  cardPins.pinned,
  deleteSelected,
  (bar) => features.addSelectionButtons(bar),
);
const { visitDetail, watchExtensionVisits, watchWebLinks } = createLibraryVisits(
  view,
  openSettings,
  openQuery,
);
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
const cards = createLibraryGrid(grid, cardPins, postCard, features.badgeKey);
const startPosition =
  isDemo || inProfile()
    ? undefined
    : createListPosition(
        cards.position,
        () =>
          !library.loadFailed &&
          !library.transferring &&
          !selected.size &&
          !searchInput.value &&
          !query.text &&
          unfiltered() &&
          query.sort === 'saved-desc',
      );
// Webのログインや共有、拡張のショートカットは起動時の行き先を優先する。
const ordinaryLaunch =
  !location.hash && [...new URLSearchParams(location.search).keys()].every((key) => key === 'lang');

let checkedFirstSave = false;
let visibleCards: readonly Favorite[] = [];
function showDailyIntro(page: 'board' | 'journal' | 'later' | 'discover') {
  currentDialog?.close();
  openDaily(view, page);
}

function showIntroPage(path: string) {
  window.open(web ? path : new URL(path, officialSite).href, '_blank', 'noopener,noreferrer');
}
const intro =
  isDemo || inProfile()
    ? undefined
    : createOnboarding(web ? 'web' : 'extension', {
        bookmark: () => openBookmark(),
        note: () => editNote(view),
        search() {
          currentDialog?.close();
          if (!unfiltered()) openQuery({ text: '', sort: query.sort });
          searchInput.focus();
          searchInput.select();
          searchInput.scrollIntoView({ block: 'center' });
        },
        transfer: () => showLibraryGuide(view, 'transfer'),
        sync: syncGuidance(web).recommendation ? () => openSettings('storage') : undefined,
        profile: () => void action(() => showProfiles()),
        social:
          !web && browserPlatform().supports('socialCapture') ? () => openSettings('social') : undefined,
        ai: browserPlatform().supports('aiSettings') ? () => openSettings('ai') : undefined,
        board: () => showDailyIntro('board'),
        journal: () => showDailyIntro('journal'),
        later: () => showDailyIntro('later'),
        rediscover: () => showDailyIntro('discover'),
        videos: () => showIntroPage(helpPath('guide') + '#quick-videos'),
        openStory: (path) => showIntroPage('.' + path),
      });
if (intro) view.startGuide = intro.guide;

function updateIntro() {
  intro?.update({
    cards: library.posts,
    eligible: !library.loadFailed && !library.transferring && !library.trash.length,
    visible: unfiltered() && !selected.size && library.sync.status !== 'standby',
    connected: !!library.sync.provider || library.sync.status !== 'local',
    query: query.text ?? '',
    matches: visibleCards,
  });
}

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

function buildSearchExamples(terms: readonly string[]) {
  subTitle.classList.add('demo-examples');
  subTitle.append(el('span', '', uiText('検索例', 'Try a search')));
  for (const term of terms) {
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
  if (notices) utilities.append(notices.trigger);
  if (!isDemo) profileHeader(utilities, () => openSettings('data'));
  topbar.append(breadcrumbs, utilities);

  if (isDemo) {
    subTitle.replaceChildren();
    if (demoExamples) buildSearchExamples(demoExamples.terms);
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

const heading = el('div', 'page-heading');
const headingActions = el('div', 'heading-actions');

function buildHeading() {
  const headingLeft = el('div');
  headingLeft.append(el('p', 'eyebrow', 'SAVED WITH LOVE'), pageTitle, subTitle);

  if (web && articles.search)
    searchInput.placeholder = uiText('本文・メモ・作品タグ・URLで検索', 'Search cards, notes, tags or URLs');

  const actions = [
    ...additionalSaveActions(),
    button(uiText('メモを追加', 'Add note'), 'button secondary add-note', () => editNote(view), 'memo'),
    button(uiText('URLを追加', 'Add URL'), 'button primary', () => openBookmark(), 'plus'),
  ];
  headingActions.append(...actions.map(labelSaveAction));
  heading.append(headingLeft, headingActions);
  return heading;
}

function labelSaveAction(btn: HTMLButtonElement) {
  btn.title = btn.textContent!;
  btn.setAttribute('aria-label', btn.title);
  return btn;
}

function additionalSaveActions() {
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
  return actions;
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
  layoutSwitch = appendLayoutSwitch(right, grid, cardLayouts, isDemo);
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
  navigation.buildSidebar(app, sync.statusPanel, openSettings, demoExamples?.tip);
  const topbar = buildTopbar();

  const content = el('div', 'content');
  if (styleDemo) content.append(styleDemo.panel);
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
    ...(intro ? [intro.panel] : []),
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
  navigation.shortcuts.layouts.update(layoutSwitch, query);
  // 空の一覧では保存操作を目的選択の直下にまとめ、同じボタンを上下に重ねない。
  const starting = intro && !library.posts.length && !library.trash.length && !library.loadFailed;
  if (starting) headingActions.remove();
  else if (!headingActions.parentNode) heading.append(headingActions);
  const result = search.run();
  selectAll.disabled = result.waiting;
  if (result.waiting) {
    visibleCards = [];
    updateIntro();
    return cards.showWaiting(result.label, result.provisional);
  }

  if (isDemo)
    for (const btn of subTitle.querySelectorAll('button')) {
      btn.setAttribute('aria-pressed', String(query.text === btn.textContent && unfiltered()));
    }
  if (selected.size) {
    const visible = new Set(result.matches.map((item) => item.id));
    for (const id of selected) if (!visible.has(id)) selected.delete(id);
  }
  cards.showMatches(result.matches, result.queryKey);
  visibleCards = result.matches;
  updateIntro();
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
        welcome: intro?.welcome,
        additionalSaveActions: () => additionalSaveActions().map(labelSaveAction),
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

async function loadDemo() {
  library.posts = styleDemo?.cards ?? demoPosts();
  if (styleDemo?.journal) query.journal = 'only';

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
    if (!document.hidden) notices?.refresh();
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
  startPosition?.(ordinaryLaunch && !callback && !unavailable && !library.loadFailed);
  sync.start(login);

  // 認証の戻り先と共有データを処理する前には、再読み込みの操作を出さない。
  void registration?.then((worker) => {
    if (worker) watchWebUpdates(worker, main, !!login);
  });
}

void init();
