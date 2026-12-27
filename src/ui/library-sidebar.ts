import { articles } from '../integrations/articles';
import type { createLibraryFeatures } from '../integrations/features/library';
import { uiText } from '../lib/i18n';
import { journalMode, journalTag, journalFilterTitle } from '../lib/journal-filter';
import { onlyUntagged, type summarizeTags } from '../lib/query';
import { currentDialog } from './dialogs';
import { browseLabel } from '../lib/card-browse-labels';
import { openCardDetail } from './card-detail';
import { todayButton } from './daily-dialog';
import { showRecentCards } from './recent-cards';
import { editionLabel } from './edition';
import { button, el, guideLink, icon, iconButton } from './elements';
import type { createLibraryFilters } from './library-filters';
import { createLibraryShortcuts } from './library-shortcuts';
import { organizerButton, tagMark } from './tag-organizer';
import { isDemo, library, query, web, type LibraryView } from './library-state';
import { showNoteDirectory } from './note-directory';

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

// 保存した検索・ピン留めの表示はサイドバーが管理する。条件を開く操作は共通の絞り込みに委ねる。
export function createLibrarySidebar(
  sidebar: HTMLElement,
  filters: Pick<ReturnType<typeof createLibraryFilters>, 'applyQuery' | 'openQuery' | 'refine' | 'setView'>,
  openTrash: () => void,
  addSidebarButtons: ReturnType<typeof createLibraryFeatures>['addSidebarButtons'],
  view: LibraryView,
) {
  const { applyQuery, openQuery, refine, setView } = filters;
  const today = todayButton(view, sidebar);
  const narrow = matchMedia('(max-width: 600px)');
  const shortcuts = createLibraryShortcuts({ apply: openQuery, redraw: renderTags });
  let tagLimit = 60;
  let groups = library.groups;
  let journalCount = 0;
  const libraryLabel = el('div', 'section-label library-heading', uiText('ライブラリ', 'Library'));
  const sideNav = el('nav', 'main-nav');
  sideNav.setAttribute('aria-label', uiText('ライブラリ', 'Library'));
  const sourceNav = el('nav', 'source-nav');
  sourceNav.setAttribute('aria-label', uiText('保存元サイト', 'Sources'));
  let showAllSites = false;
  const tagsNav = el('nav', 'tags-nav');
  tagsNav.setAttribute('aria-label', uiText('マイタグ', 'My tags'));

  function buildSidebar(app: HTMLElement, statusPanel: HTMLElement, openSettings: () => void) {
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

    sidebar.append(libraryLabel, sideNav, shortcuts.section);

    const sitesHeading = el('div', 'tags-heading');
    sitesHeading.append(el('span', 'section-label', uiText('保存元サイト', 'Sources')), icon('link'));
    sidebar.append(sitesHeading, sourceNav);

    const tagsHeading = el('div', 'tags-heading');
    tagsHeading.append(
      el('span', 'section-label', uiText('マイタグ', 'My tags')),
      shortcuts.arrange,
      organizerButton(shortcuts.layouts, isDemo, async () => {
        if (isDemo) view.render();
        else await view.refresh();
      }),
    );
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

    // タグを先頭に移す操作は、狭い画面のメニュー内だけに残す。
    let compact = false;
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
    libraryLabel.append(toggle);
    function setTagLayout(value: boolean) {
      compact = value;
      const enabled = narrow.matches && compact;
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

    narrow.addEventListener('change', () => setTagLayout(compact));

    if (web) {
      const veil = button('', 'sidebar-veil', () => sidebar.classList.remove('open'));
      veil.setAttribute('aria-label', uiText('メニューを閉じる', 'Close menu'));
      app.append(veil);
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !currentDialog) sidebar.classList.remove('open');
      });
    }
  }

  // メモとボードの入口は同じ部品を移動する。再表示件数とキーボード操作は共通。
  function installToday(topbar: HTMLElement) {
    if (isDemo) return;
    function place() {
      for (const entry of today.item.children) entry.classList.toggle('nav-item', narrow.matches);
      if (narrow.matches) sideNav.firstElementChild?.after(today.item);
      else topbar.querySelector('.breadcrumbs')!.after(today.item);
    }
    narrow.addEventListener('change', place);
    place();
  }

  // 狭い画面で開くメニューと、広い画面で一覧を広げる設定は独立させる。
  function installSidebarToggle(breadcrumbs: HTMLElement) {
    const key = 'truefav:library:sidebar-collapsed';
    const toggle = iconButton('', 'sidebar', () => {
      const collapsed = !sidebar.classList.contains('collapsed');
      setCollapsed(collapsed);
      toggle.focus();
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
      // 同じボタンを一覧側に移す。閉じた後にレールや余白を残さず、キーボードでも開き直せる。
      if (collapsed) breadcrumbs.firstElementChild!.after(toggle);
      else libraryLabel.append(toggle);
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
  }

  // 一覧が変わったら、操作中の検索欄やメニューの枠は残し、件数や選択肢を更新する。
  function renderSidebar(summary: ReturnType<typeof summarizeTags>, journals: number) {
    const { untagged } = summary;
    groups = summary.groups;
    journalCount = journals;
    sideNav.replaceChildren();
    const all = button(uiText('お気に入り一覧', 'Favorites'), 'nav-item', () => setView('all'), 'grid');
    all.classList.toggle(
      'active',
      journalMode(query) !== 'only' &&
        !onlyUntagged(query) &&
        !query.tags?.length &&
        !query.sourceSite &&
        !query.workTag &&
        !query.author,
    );
    const visibleCount = library.posts.length - (journalMode(query) === 'include' ? 0 : journalCount);
    all.append(el('span', 'nav-count', visibleCount.toLocaleString()));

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
    sideNav.append(all);
    if (!isDemo) {
      today.refresh();
      if (narrow.matches) sideNav.append(today.item);
    }
    sideNav.append(untaggedBtn);
    if (!isDemo) {
      sideNav.append(
        button(
          browseLabel.recent(),
          'nav-item recent-open',
          () => {
            sidebar.classList.remove('open');
            showRecentCards((card) => openCardDetail(card, view));
          },
          'history',
        ),
      );
    }

    const trashButton = button(uiText('ゴミ箱', 'Trash'), 'nav-item trash-nav', openTrash, 'trash');
    trashButton.append(el('span', 'nav-count', library.trash.length.toLocaleString()));

    // メモ本文は追加機能に渡さず、一覧の内部でのみリンクを調べる。
    sideNav.append(
      button(
        uiText('メモのリンク', 'Note links'),
        'nav-item note-directory-nav',
        () => {
          sidebar.classList.remove('open');
          showNoteDirectory(view);
        },
        'memo',
      ),
    );
    addSidebarButtons(sideNav, () => sidebar.classList.remove('open'));
    sideNav.append(trashButton);
    renderSources();
    renderTags();
  }

  // サイト一覧を折りたたんでも、選択中のサイトは見える位置に残す。
  function renderSources() {
    const { sites } = groups;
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
          renderSources();
          sourceNav.querySelector<HTMLButtonElement>('.source-more')?.focus({ preventScroll: true });
        },
      );
      more.setAttribute('aria-expanded', String(showAllSites));
      sourceNav.append(more);
    }
    if (!sites.length)
      sourceNav.append(el('p', 'tags-empty', uiText('保存元サイトはありません', 'No sources yet')));
  }

  // マイタグは少しずつ表示する。選択中のタグは件数にかかわらず残す。
  function renderTags() {
    const tags = shortcuts.order(groups.tags);
    tagsNav.replaceChildren();
    if (journalCount) {
      const active = journalMode(query) === 'only';
      const tag = button(journalTag(), 'tag-nav-item journal-tag', () =>
        setView('all', { journal: active ? undefined : 'only' }),
      );
      tag.prepend(icon('sparkle'));
      tag.title = journalFilterTitle();
      tag.classList.toggle('active', active);
      tag.setAttribute('aria-pressed', String(active));
      tag.append(el('span', 'tag-count', journalCount.toLocaleString()));
      tagsNav.append(tag);
    }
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
      const dot = tagMark(
        shortcuts.layouts.preferences().tags.get(tag),
        ['#e59a83', '#a8ae8b', '#a69fc4', '#86aeb2', '#d5b77c'][i % 5],
      );
      dot.classList.add('tag-dot');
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
          renderTags();
        }),
      );
    if (!tags.length && !journalCount)
      tagsNav.append(
        el('p', 'tags-empty', uiText('タグを付けると\nここに表示されます', 'Your tags will appear here.')),
      );
  }

  return { buildSidebar, installToday, installSidebarToggle, renderSidebar, shortcuts, today };
}
