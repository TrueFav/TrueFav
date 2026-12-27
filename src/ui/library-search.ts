import { articles } from '../integrations/articles';
import { readArticleBodies } from '../lib/client';
import { fileSearchOption } from './file-search-option';
import { uiText } from '../lib/i18n';
import type { Favorite } from '../lib/types';
import { toast } from './dialogs';
import { el, icon } from './elements';
import { createLibraryResults } from './library-results';
import { isDemo, library, query, sampleBodies } from './library-state';

// 通常の検索は同期的に完了する。ファイル情報と記事本文を待つ場合だけ、完了後に同じ条件で再描画する。
export function createLibrarySearch(renderGrid: () => void) {
  const searchCache = new WeakMap<Favorite, string>();

  const files = fileSearchOption(searchCache, renderGrid);
  let fileResultsSource: Favorite[] | undefined;

  function buildSearchArea(searchInput: HTMLInputElement) {
    const searchArea = el('div', 'search-area');
    const searchWrap = el('label', 'search-wrap');
    searchWrap.append(icon('search'), searchInput);
    const searchHint = el('span', 'search-key', '/');
    searchWrap.append(searchHint);
    searchArea.append(searchWrap);
    if (!isDemo) searchArea.append(files.area);
    return searchArea;
  }

  // 本文検索がある版だけ、一覧の表示前に検索結果を待つ。
  const results = createLibraryResults({
    articles: articles.search,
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

  function run() {
    const { includeFiles, searchingFiles, matches: fileMatches } = files.run(query);
    const result = results.run(query, { includeFiles });
    if (searchingFiles || result.waiting) {
      // 削除・再登録や検索許可の取り消し後は、次の検索を待つ間にも以前の一致を表示しない。
      const clearPrevious = !!fileResultsSource && (!includeFiles || fileResultsSource !== library.posts);
      if (clearPrevious) fileResultsSource = undefined;
      const label = searchingFiles
        ? uiText('ファイルの検索情報を確認中…', 'Checking file search data…')
        : uiText('本文を検索中…', 'Searching articles…');
      return { waiting: true, provisional: clearPrevious ? result.matches() : undefined, label } as const;
    }
    const matches = result.matches(fileMatches);
    fileResultsSource = includeFiles ? library.posts : undefined;
    return { waiting: false, matches, queryKey: JSON.stringify([query, includeFiles]) } as const;
  }

  return {
    buildSearchArea,
    run,
    updateFileOption: files.updateFileOption,
    leavePage: files.leavePage,
    resetFiles: files.reset,
  };
}
