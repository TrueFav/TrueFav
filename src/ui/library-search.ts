import { articles } from '../integrations/articles';
import { loadFileCache, readArticleBodies } from '../lib/client';
import { createFileSearch, searchableFile } from '../lib/file-search';
import { uiText } from '../lib/i18n';
import { createLibraryQuery } from '../lib/query';
import type { Favorite } from '../lib/types';
import { toast } from './dialogs';
import { el, icon } from './elements';
import { isDemo, library, query, sampleBodies } from './library-state';

// 通常の検索は同期的に完了する。ファイル情報と記事本文を待つ場合だけ、完了後に同じ条件で再描画する。
export function createLibrarySearch(renderGrid: () => void) {
  const searchCache = new WeakMap<Favorite, string>();
  const searchLibrary = createLibraryQuery(searchCache);

  // この画面を開いている間だけの許可。設定・クラウド・バックアップには保存しない。
  const fileSearch = createFileSearch({ read: loadFileCache, cache: searchCache, renderGrid });
  const useFileData = el('input');
  const fileSearchArea = el('div', 'field-hint');
  const fileHint = el('div');
  const fileWarning = el('div');
  let fileResultsSource: Favorite[] | undefined;

  function buildSearchArea(searchInput: HTMLInputElement) {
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

  function updateFileOption() {
    fileSearchArea.hidden = !library.posts.some(searchableFile);
    if (fileSearchArea.hidden) useFileData.checked = false;
  }

  // 保存・同期時は検索結果だけを破棄し、画面を離れるときは利用許可も取り消す。
  function leavePage() {
    useFileData.checked = false;
    fileSearch.reset();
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

  function run() {
    const includeFiles = !isDemo && !library.loadFailed && useFileData.checked;
    fileHint.hidden = !includeFiles;
    const searchingFiles = fileSearch.waiting(library.posts, query, includeFiles, library.indexes);
    const searchingArticles = waitingForArticleSearch?.(query, includeFiles);
    fileWarning.textContent =
      !searchingFiles && fileSearch.incomplete
        ? uiText(
            '一部のファイルの検索情報を読み取れませんでした。',
            'Some file search data could not be read.',
          )
        : '';
    if (searchingFiles || searchingArticles) {
      // 削除・再登録や検索許可の取り消し後は、次の検索を待つ間にも以前の一致を表示しない。
      const clearPrevious = !!fileResultsSource && (!includeFiles || fileResultsSource !== library.posts);
      if (clearPrevious) fileResultsSource = undefined;
      const label = searchingFiles
        ? uiText('ファイルの検索情報を確認中…', 'Checking file search data…')
        : uiText('本文を検索中…', 'Searching articles…');
      return { waiting: true, clearPrevious, label } as const;
    }
    const matches = searchLibrary(
      library.posts,
      query,
      library.bodyHits,
      library.indexes,
      fileSearch.matches,
    );
    fileResultsSource = includeFiles ? library.posts : undefined;
    return { waiting: false, matches, queryKey: JSON.stringify([query, includeFiles]) } as const;
  }

  return { buildSearchArea, run, updateFileOption, leavePage, resetFiles: fileSearch.reset };
}
