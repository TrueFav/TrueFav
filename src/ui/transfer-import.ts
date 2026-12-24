import { detectMigrationFile, migrationFileTypes, type MigrationId } from '../integrations/migrations';
import { currentLanguage, uiText } from '../lib/i18n';
import { migrateBookmarks, migrateSource } from '../lib/migration';
import { extractOfflineBackup } from '../lib/offline-import';
import { undoMigration } from '../lib/repository';
import type { cardTransfer } from '../lib/transfer';
import type { Bookmark } from '../lib/types';
import { UserError } from '../lib/user-error';
import {
  confirmBackupRestore,
  importSharingNotice,
  restoreLibrary,
  type RestoreProgress as Progress,
} from './backup-flow';
import { inspectBackupControl } from './backup-inspection';
import { openBackupFile } from './backup-password';
import { readBookmarks, type BookmarkInput } from './bookmark-import';
import { button, el, icon } from './elements';
import { isDemo, type LibraryView, library } from './library-state';
import { chooseNotionColumns } from './migration-notion';
import { migrationPicker, type MigrationPickerOptions } from './migration-picker';
import { previewMigration } from './migration-preview';
import type { RunTransfer } from './transfer-panel';

const count = (n: number) => n.toLocaleString(currentLanguage());

// このタブで直前に移行したカードだけを覚える。履歴用にメモやリンクを永続化しない。
let recentMigration: Bookmark[] = [];

function migrationUndo(run: RunTransfer, refresh: LibraryView['refresh']) {
  const undo = el('div', 'migration-undo');
  const undoButton = button(
    '',
    'button secondary',
    () => {
      const cards = recentMigration;
      if (isDemo || !cards.length || library.transferring) return;
      if (
        !window.confirm(
          uiText(
            '今回追加した{0}件のうち、変更のないカードだけをゴミ箱に移しますか？ 同期中の端末にも反映されます。すでにAIへ渡した内容は取り消せません。',
            'Move only unchanged cards from this import ({0} added) to Trash? This affects synced devices. Data already sent to AI cannot be recalled.',
            count(cards.length),
          ),
        )
      )
        return;
      void run('undo', uiText('取り込みを取り消しています…', 'Undoing import…'), async () => {
        const moved = await undoMigration(cards);
        recentMigration = [];
        await refresh();
        return uiText(
          'ゴミ箱に移動しました（{0}件）。変更済みなどで除外したカードは{1}件です。',
          'Moved to Trash ({0}). Changed or unavailable cards skipped ({1}).',
          count(moved),
          count(cards.length - moved),
        );
      });
    },
    'trash',
  );
  undoButton.id = 'undo-migration';
  function showUndo(busy: boolean) {
    undo.hidden = isDemo || !recentMigration.length;
    undoButton.disabled = busy || undo.hidden;
    if (undo.hidden) {
      undo.replaceChildren();
      return;
    }
    undoButton.querySelector('span')!.textContent = uiText(
      '今回の取り込みを取り消す（{0}件）',
      'Undo last import ({0})',
      count(recentMigration.length),
    );
    if (!undo.hasChildNodes())
      undo.append(
        undoButton,
        el(
          'p',
          'field-hint',
          uiText(
            'このタブの再読み込み、または次の取り込みまで取り消せます。',
            'Available in this tab until you reload it or start another import.',
          ),
        ),
      );
  }
  showUndo(false);

  return { element: undo, button: undoButton, setBusy: showUndo };
}

function appendFilePicker(
  panel: HTMLElement,
  transfer: typeof cardTransfer,
  accepted: string,
  status: HTMLParagraphElement,
) {
  const file = el('input');
  const inspection = inspectBackupControl();

  panel.append(
    el('hr', 'section-divider'),
    el('h3', 'panel-title import-heading', uiText('データを取り込む', 'Import data')),
    inspection,
    el(
      'p',
      'panel-description',
      uiText(
        '暗号化バックアップ（.tfbackup）を選ぶとパスワード入力欄が開きます。JSONLや閲覧用HTMLも復元できます。未取得の記事本文を補い、既存のカードを上書きしたり削除済みのカードや本文を復活させたりしません。',
        'Choose a .tfbackup file to enter its password. You can also restore JSONL or offline HTML. Missing articles are restored without overwriting cards or bringing back deleted cards or text.',
      ),
    ),
    el(
      'p',
      'field-hint',
      uiText(
        'ブラウザのブックマークHTMLはフォルダー別、EvernoteのENEXはタグ別に選び、追加件数を確認できます。',
        'Preview and select browser bookmarks by folder (HTML) or Evernote notes by tag (ENEX).',
      ),
    ),
    el(
      'p',
      'field-hint',
      uiText(
        'Raindrop.ioはコレクション別、Pocketはタグ別に選べます。書き出し済みのCSV（UTF-8）を選んでください。',
        'Select collections from Raindrop.io or tags from Pocket using a previously exported UTF-8 CSV.',
      ),
    ),
  );

  const sharing = el('p', 'field-hint', importSharingNotice());
  sharing.id = 'transfer-sharing-notice';
  const upload = el('label', 'upload-area');
  upload.append(
    icon('upload'),
    el('strong', '', uiText('ファイルを選んで取り込む', 'Choose file to import')),
    el('span', '', accepted),
  );

  file.type = 'file';
  const extensions = transfer.formats.map((format) => '.' + format.extension);
  const mimeTypes = transfer.formats.map((format) => format.mimeType.split(';')[0]);
  file.accept = [
    ...new Set([
      '.tfbackup',
      '.jsonl',
      '.html',
      '.htm',
      ...migrationFileTypes.exclusive.extensions,
      ...extensions,
      ...migrationFileTypes.shared.extensions,
      'text/html',
      ...mimeTypes,
      'text/csv',
    ]),
  ].join(',');
  file.setAttribute('aria-label', uiText('取り込む{0}ファイル', '{0} file to import', accepted));
  file.disabled = isDemo;

  file.setAttribute('aria-describedby', sharing.id + ' ' + status.id);

  upload.append(file);
  panel.append(sharing, upload);
  return { file, inspection };
}

async function importCardFile(picked: File, transfer: typeof cardTransfer) {
  // ファイル選択欄の絞り込みを外した場合も、未登録の形式は読み込まない。
  const format = transfer.formatForFile(picked.name);
  if (picked.size > 100_000_000)
    throw new UserError(
      uiText(
        '大きなデータの移行には本文を含むJSONLを使ってください。',
        'For large libraries, use a JSONL backup with article text.',
      ),
    );

  const { imported, skipped } = await transfer.importData(await picked.text(), format.extension);
  return skipped
    ? uiText(
        '{0}件を取り込みました（{1}件をスキップ）。',
        'Imported ({0}) · Skipped ({1})',
        count(imported),
        count(skipped),
      )
    : uiText('{0}件を取り込みました。', 'Imported ({0})', count(imported));
}

// 取り込み元の選択から確認、登録、取り消しまで、利用するファイル選択画面にかかわらず共通にする。
export function appendMigrations(
  panel: HTMLElement,
  status: HTMLParagraphElement,
  run: RunTransfer,
  refresh: LibraryView['refresh'],
  options?: MigrationPickerOptions,
) {
  const migration = migrationPicker(
    (kind, files) => {
      void run('import', uiText('ファイルを確認しています…', 'Checking file…'), (progress) =>
        importSelection(kind, files, progress),
      );
    },
    (source) => {
      void run('import', uiText('リンクを確認しています…', 'Checking links…'), (progress) =>
        importSelection('bookmarks', source, progress),
      );
    },
    options,
  );
  migration.setDisabled(isDemo);
  const undo = migrationUndo(run, refresh);
  panel.append(migration.panel, status, undo.element);

  async function importSelection(kind: MigrationId, source: File[] | BookmarkInput, progress: Progress) {
    const report = (phase: 'check' | 'restore', n: number, total: number) => {
      progress(
        phase === 'check'
          ? uiText('確認中… {0}件を確認しました。', 'Checking… {0} checked.', count(n))
          : uiText(
              '取り込み中… {1}件中{0}件を処理しました。',
              'Importing… {0} of {1} processed.',
              count(n),
              count(total),
            ),
        n <= 32,
      );
    };
    const remember = (cards: Bookmark[]) => {
      recentMigration = cards;
    };
    const result = Array.isArray(source)
      ? await migrateSource(kind, source, previewMigration, report, remember, chooseNotionColumns)
      : await migrateBookmarks(
          await readBookmarks(source),
          (info) => previewMigration(info, source.type),
          report,
          remember,
        );
    if (!result) return uiText('カードは追加されませんでした。', 'No cards were added.');
    if (!Array.isArray(source) && source.type === 'urls') migration.bookmarks.urls.value = '';
    await refresh();
    return result.unselected
      ? uiText(
          '{0}件を取り込みました（選択外{1}件、スキップ{2}件）。',
          'Imported ({0}) · Not selected ({1}) · Skipped ({2})',
          count(result.imported),
          count(result.unselected),
          count(result.skipped),
        )
      : uiText(
          '{0}件を取り込みました（{1}件をスキップ）。',
          'Imported ({0}) · Skipped ({1})',
          count(result.imported),
          count(result.skipped),
        );
  }

  return { migration, undo, importSelection };
}

export function clearMigrationUndo() {
  recentMigration = [];
}

export function appendImports(
  panel: HTMLElement,
  transfer: typeof cardTransfer,
  accepted: string,
  run: RunTransfer,
  refresh: LibraryView['refresh'],
) {
  const status = el('p', 'import-result');
  status.id = 'transfer-import-status';
  const { file, inspection } = appendFilePicker(panel, transfer, accepted, status);
  const { migration, undo, importSelection } = appendMigrations(panel, status, run, refresh);
  const { picker, choose, chooseFolder } = migration;

  async function restore(file: Blob, progress: Progress) {
    const restored = await restoreLibrary(file, confirmBackupRestore, progress);
    if (!restored) return uiText('取り込みをキャンセルしました。', 'Import canceled.');
    await refresh();
    return restored;
  }

  async function importFile(picked: File, progress: Progress) {
    // 暗号化バックアップは復号後にJSONLとして復元する。拡張子で再判定しない。
    const opened = await openBackupFile(picked);
    if (!opened) return uiText('取り込みをキャンセルしました。', 'Import canceled.');
    if (opened !== picked) return restore(opened, progress);

    const name = picked.name.toLowerCase();
    const kind = await detectMigrationFile(picked, name);
    if (kind) return importSelection(kind, [picked], progress);

    // 閲覧用HTMLの検査に失敗した場合も、そのままリンクの取り込みには回さない。
    if (/\.html?$/.test(name)) return restore(await extractOfflineBackup(picked), progress);
    if (name.endsWith('.jsonl')) return restore(picked, progress);

    const message = await importCardFile(picked, transfer);
    await refresh();
    return message;
  }

  file.addEventListener('change', () => {
    const picked = file.files?.[0];
    if (!picked) return;
    void run('import', uiText('ファイルを確認しています…', 'Checking file…'), (progress) =>
      importFile(picked, progress),
    );
  });

  function setBusy(busy: boolean) {
    file.disabled = busy || isDemo;
    migration.setDisabled(busy || isDemo);
    for (const control of inspection.querySelectorAll<HTMLInputElement | HTMLButtonElement>('button,input'))
      control.disabled = busy || inspection.getAttribute('aria-busy') === 'true';
    undo.setBusy(busy);
  }
  return {
    status,
    controls: { import: file, undo: undo.button },
    focusTargets: [file, choose, chooseFolder, migration.bookmarks.direct, migration.bookmarks.preview],
    setBusy,
    clearFiles() {
      file.value = '';
      picker.value = '';
    },
    clearUndo: clearMigrationUndo,
  };
}
