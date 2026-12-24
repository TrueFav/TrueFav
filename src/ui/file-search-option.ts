import { loadFileCache } from '../lib/client';
import { createFileSearch, searchableFile } from '../lib/file-search';
import { uiText } from '../lib/i18n';
import type { SearchCache } from '../lib/query';
import type { Query } from '../lib/types';
import { el } from './elements';
import { isDemo, library } from './library-state';

export function fileSearchOption(searchCache: SearchCache, renderGrid: () => void) {
  // この画面を開いている間だけの許可。設定・クラウド・バックアップには保存しない。
  const fileSearch = createFileSearch({ read: loadFileCache, cache: searchCache, renderGrid });
  const useFileData = el('input');
  const fileSearchArea = el('div', 'field-hint');
  const fileHint = el('div');
  const fileWarning = el('div');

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

  function updateFileOption() {
    fileSearchArea.hidden = !library.posts.some(searchableFile);
    if (fileSearchArea.hidden) useFileData.checked = false;
  }

  // 保存・同期時は検索結果だけを破棄し、画面を離れるときは利用許可も取り消す。
  function leavePage() {
    useFileData.checked = false;
    fileSearch.reset();
  }

  function run(query: Query, skip = false) {
    const includeFiles = !skip && !isDemo && !library.loadFailed && useFileData.checked;
    fileHint.hidden = !includeFiles;
    const searchingFiles = fileSearch.waiting(library.posts, query, includeFiles, library.indexes);
    fileWarning.textContent =
      !searchingFiles && fileSearch.incomplete
        ? uiText(
            '一部のファイルの検索情報を読み取れませんでした。',
            'Some file search data could not be read.',
          )
        : '';

    return { includeFiles, searchingFiles, matches: fileSearch.matches };
  }
  return { area: fileSearchArea, updateFileOption, leavePage, reset: fileSearch.reset, run };
}
