import {
  isMigrationId,
  migrationCatalog,
  migrationSource,
  type MigrationId,
} from '../integrations/migrations';
import { uiText } from '../lib/i18n';
import { bookmarkInputs, type BookmarkInput } from './bookmark-import';
import { button, el } from './elements';

export function migrationPicker(
  onChoose: (id: MigrationId, files: File[]) => void,
  onBookmarks: (source: BookmarkInput) => void,
) {
  const panel = el('section', 'migration-import');
  const title = el('h3', 'panel-title', uiText('ほかのサービスから移行', 'Import from another service'));
  const label = el('label', '', uiText('移行元', 'Import source'));
  const select = el('select', 'text-input');
  select.id = label.htmlFor = 'migration-source';
  const hint = el('p', 'field-hint');
  hint.id = 'migration-source-hint';
  const bookmarks = bookmarkInputs(onBookmarks);
  const picker = el('input');
  picker.type = 'file';
  picker.hidden = true;
  const folder = el('input');
  folder.type = 'file';
  folder.hidden = true;
  folder.multiple = true;
  const supportsFolders = 'webkitdirectory' in folder;
  if (supportsFolders) folder.webkitdirectory = true;
  const chooseFolder = button(
    uiText('Markdownのフォルダーを選択', 'Choose a Markdown folder'),
    'button secondary',
    () => folder.click(),
    'upload',
  );
  chooseFolder.id = 'import-markdown-folder';
  const choose = button('', 'button secondary', () => picker.click(), 'upload');
  for (const control of [choose, chooseFolder])
    control.setAttribute(
      'aria-describedby',
      [hint.id, 'transfer-sharing-notice', 'transfer-import-status'].join(' '),
    );
  select.setAttribute('aria-describedby', hint.id);
  for (const { id, name, format } of migrationCatalog) {
    const display =
      id === 'bookmarks'
        ? uiText('ブラウザのブックマーク', 'Browser bookmarks')
        : id === 'hatena'
          ? uiText('はてなブックマーク', 'Hatena Bookmark')
          : name;
    const entry = el(
      'option',
      '',
      id === 'bookmarks' ? display : uiText('{0}（{1}）', '{0} ({1})', display, format),
    );
    entry.value = id;
    select.append(entry);
  }
  function update() {
    const id = select.value;
    if (!isMigrationId(id)) return;
    const source = migrationSource(id);
    choose.id = 'import-' + id;
    choose.querySelector('span')!.textContent =
      id === 'bookmarks'
        ? uiText('ブックマークのHTMLを選ぶ', 'Choose a bookmarks HTML file')
        : source.label();
    picker.value = '';
    picker.accept = source.accept;
    picker.multiple = !!source.multiple;
    if (supportsFolders && id === 'markdown') panel.append(chooseFolder, folder);
    else {
      chooseFolder.remove();
      folder.remove();
    }
    if (id === 'bookmarks') hint.after(bookmarks.panel);
    else bookmarks.panel.remove();
    hint.textContent = id === 'bookmarks' ? bookmarks.hint : source.hint();
  }
  panel.append(title, label, select, hint, choose, picker);
  select.addEventListener('change', update);
  update();
  picker.addEventListener('change', () => {
    const files = Array.from(picker.files ?? []);
    if (files.length && isMigrationId(select.value)) onChoose(select.value, files);
  });
  folder.addEventListener('change', () => {
    const files = Array.from(folder.files ?? []);
    folder.value = '';
    if (files.length && select.value === 'markdown') onChoose('markdown', files);
  });
  function setDisabled(disabled: boolean) {
    for (const control of [
      picker,
      choose,
      select,
      chooseFolder,
      folder,
      bookmarks.urls,
      bookmarks.direct,
      bookmarks.preview,
    ])
      control.disabled = disabled;
  }
  return { panel, picker, choose, select, chooseFolder, bookmarks, setDisabled };
}

// 移行ガイドから移動してもファイル選択・読み取り・保存は利用者の操作を待つ。
export function openMigrationLink(openData: () => void) {
  const match = /^#migrate(?:=([a-z][a-z0-9-]*))?$/.exec(location.hash);
  if (!match || (match[1] && !isMigrationId(match[1]))) return;
  history.replaceState(null, '', location.pathname + location.search);
  openData();
  const select = document.querySelector<HTMLSelectElement>('#settings-panel #migration-source');
  if (!select || select.disabled) return;
  if (match[1]) {
    select.value = match[1];
    select.dispatchEvent(new Event('change'));
  }
  select.focus({ preventScroll: true });
  select.closest('section')?.scrollIntoView({ block: 'center' });
}
