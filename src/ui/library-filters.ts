import { articles } from '../integrations/articles';
import { uiText } from '../lib/i18n';
import { onlyUntagged } from '../lib/query';
import { socialInfo } from '../lib/social';
import type { Query } from '../lib/types';
import { button, el, type IconName } from './elements';
import { query, resetQuery, selected, web } from './library-state';

export function pageHeading() {
  if (query.author) return uiText('{0}の保存済み投稿', 'Saved items by {0}', query.author.label);
  if (query.sourceSite) return query.sourceSite + uiText('の保存一覧', ' · Saved items');
  if (query.tags?.[0]) return uiText('{0}の保存一覧', 'Saved under {0}', query.tags[0]);
  if (onlyUntagged(query)) return uiText('未整理', 'Untagged');
  return uiText('お気に入り一覧', 'Favorites');
}

interface KindFilter {
  kind: NonNullable<Query['kind']>;
  label: string;
  icon?: IconName;
  hint?: string;
}

function kindFilters(): KindFilter[] {
  return [
    { kind: 'all', label: uiText('すべて', 'All') },
    {
      kind: 'articles',
      label: uiText('記事', 'Articles'),
      icon: 'memo',
      hint: uiText(
        'noteの記事や、検索用に記事本文を保存したWebページ',
        'Articles on note.com and pages with saved article text',
      ),
    },
    {
      kind: 'files',
      label: uiText('ファイル', 'Files'),
      icon: 'file',
      hint: uiText('クラウドのファイルリンクと端末のファイル', 'Cloud file links and local files'),
    },
    {
      kind: 'image',
      label: uiText('画像', 'Images'),
      icon: 'image',
      hint: uiText(
        '画像を添付したカード、画像付きのX投稿、pixivのイラスト・マンガ、ニコニコ静画、TikTokの写真、Instagramの通常投稿',
        'Cards with images, illustrated posts, pixiv art and manga, Niconico Seiga and photo posts',
      ),
    },
    {
      kind: 'video',
      label: uiText('動画', 'Videos'),
      icon: 'play',
      hint: uiText(
        '動画付きのX投稿、YouTube、ニコニコ動画、TikTokの動画、Instagramのリール・動画',
        'Video posts, YouTube, Niconico Video, TikTok and Instagram Reels',
      ),
    },
    {
      kind: 'links',
      label: uiText('リンクあり', 'Links'),
      icon: 'link',
      hint: uiText('本文や説明文に別のリンクがある投稿・動画', 'Posts or videos containing another link'),
    },
    {
      kind: 'text',
      label: uiText('テキスト', 'Text'),
      icon: 'text',
      hint: uiText('画像・動画・リンクのない投稿、pixivの小説', 'Text-only posts and pixiv novels'),
    },
  ];
}

// 入力中は結果だけを描き直す。条件の切り替え時は選択状態とサイドバーも更新する。
export function createLibraryFilters(sidebar: HTMLElement, render: () => void, renderGrid: () => void) {
  const filterRow = el('div', 'filter-row');
  const sort = el('select');
  const searchInput = el('input');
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

  function renderFilters(saveSearch: HTMLButtonElement) {
    filterRow.replaceChildren();
    const kinds = el('div', 'kind-filters');
    filterRow.append(kinds);
    for (const { kind, label, icon, hint } of kindFilters()) {
      const btn = button(label, 'filter-chip', () => refine({ kind }), icon);
      if (hint) btn.title = hint;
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
    filterRow.append(saveSearch);

    // スマホで条件を呼び出したときも、選択中の種類を横スクロールの外に残さない。
    if (web && query.kind !== 'all' && kinds.scrollWidth > kinds.clientWidth) {
      const active = kinds.querySelector('.active')?.getBoundingClientRect();
      const row = kinds.getBoundingClientRect();
      if (active && active.right > row.right)
        kinds.scrollLeft = active.left - row.left - (row.width - active.width) / 2;
    }
  }

  return { searchInput, sort, filterRow, renderFilters, setView, applyQuery, openQuery, refine };
}
