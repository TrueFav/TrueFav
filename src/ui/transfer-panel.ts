import { inspectBackupControl } from './backup-inspection';
import { UserError, userErrorMessage } from '../lib/user-error';
import { rememberFailure } from '../lib/storage-health';
import { attachmentSummary, hasDeferredImages } from '../lib/attachment-summary';
import { listPosts, loadAttachments } from '../lib/client';
import { exportMarkdown } from '../lib/markdown-export';
import { currentLanguage, uiText } from '../lib/i18n';
import { writeBackup } from '../lib/backup';
import { writeEncryptedBackup } from '../lib/encrypted-backup';
import { backupPassword, openBackupFile } from './backup-password';
import { writeOfflineHtml } from '../lib/offline-viewer';
import { extractOfflineBackup } from '../lib/offline-import';
import { migrateBookmarks, migrateSource } from '../lib/migration';
import { readBookmarks, type BookmarkInput } from './bookmark-import';
import type { MigrationId } from '../integrations/migrations';
import { migrationPicker } from './migration-picker';
import { undoMigration } from '../lib/repository';
import type { Bookmark } from '../lib/types';
import { detectMigrationCsv } from '../lib/migration-csv';
import { previewMigration } from './migration-preview';
import { chooseNotionColumns } from './migration-notion';
import { noteDownload, trackFile } from '../lib/backup-record';
import {
  confirmBackupRestore,
  importSharingNotice,
  restoreLibrary,
  shortcutChoice,
  type RestoreProgress as Progress,
} from './backup-flow';
import { writeOutsideMcpFile } from '../lib/mcp-export';
import { cardTransfer, IMPORT_CHAR_LIMIT, IMPORT_ROW_LIMIT } from '../lib/transfer';
import { toast, panelUpdates } from './dialogs';
import { button, download, el, icon } from './elements';
import { isDemo, library, type LibraryView } from './library-state';

// 形式の数が変わっても、表示名とファイル選択欄が同じ登録表を使う。
function formatList(labels: string[], conjunction: string) {
  if (labels.length === 1) return labels[0];
  return labels.slice(0, -1).join(uiText('・', ', ')) + conjunction + labels.at(-1);
}

async function saveBackup(
  name: string,
  progress: (count: number) => void,
  html: boolean,
  includeShortcuts: boolean,
  password?: string,
) {
  const picker = (
    window as Window & {
      showSaveFilePicker?: (options: { suggestedName: string }) => Promise<FileSystemFileHandle>;
    }
  ).showSaveFilePicker;
  const receipt = picker
    ? trackFile(password !== undefined ? 'tfbackup' : html ? 'html' : 'jsonl')
    : undefined;
  const options = { includeShortcuts, record: receipt?.record };
  const write = (sink: (part: Blob) => Promise<void>) =>
    password !== undefined
      ? writeEncryptedBackup(password, sink, progress, undefined, options)
      : html
        ? writeOfflineHtml(sink, progress, options)
        : writeBackup(sink, progress, undefined, undefined, options);

  // 保存先を直接選べる環境では、MCP共有先との重複を確認してから少しずつ書き込む。
  if (picker) {
    let target: FileSystemFileHandle;
    try {
      target = await picker.call(window, { suggestedName: name });
    } catch (error) {
      // 選択画面のキャンセルと、書き込み中の中断は区別する。
      if (error instanceof DOMException && error.name === 'AbortError') return;
      throw error;
    }
    const stats = await writeOutsideMcpFile(target, (stream) => write((chunk) => stream.write(chunk)));
    await receipt?.completed();
    return stats;
  }

  // 直接書き込めない環境では、完成したファイルをまとめてダウンロードする。
  const parts: Blob[] = [];
  const stats = await write(async (chunk) => {
    parts.push(chunk);
  });
  download(new Blob(parts), name, html ? 'text/html;charset=utf-8' : 'application/octet-stream');
  await noteDownload();
  return { ...stats, download: true };
}

type Operation = 'backup' | 'encrypted' | 'html' | 'export' | 'import' | 'undo';
type Report = (operation: Operation, message: string, state: 'busy' | 'done' | 'error') => void;

// タブを切り替えると設定欄が作り直される。作業中だけ、最新の欄に進捗を引き継ぐ。
let active: { operation: Operation; message: string; report: Report } | undefined;
// このタブで直前に移行したカードだけを覚える。履歴用にメモやリンクを永続化しない。
let recentMigration: Bookmark[] = [];

const count = (n: number) => n.toLocaleString(currentLanguage());

function transferError(error: unknown, operation: Operation) {
  if (operation === 'undo')
    return uiText(
      '取り込みを取り消せませんでした。もう一度お試しください。',
      'Could not undo the import. Please try again.',
    );
  if (operation === 'import') {
    // 構文エラーには、取り込んだファイルの一部が含まれることがある。
    if (error instanceof SyntaxError || error instanceof TypeError)
      return uiText(
        'ファイルを読み取れません。形式を確認するか、別のコピーを選んでください。',
        'Could not read the file. Check the format or choose another copy.',
      );
    if (error instanceof DOMException)
      return uiText(
        '取り込みが止まりました。ファイルと空き容量を確認し、同じファイルを選び直してください。',
        'Import stopped. Check the file and available space, then select it again.',
      );
  } else if (error instanceof DOMException) {
    return uiText(
      '書き出しが止まりました。保存先の権限と空き容量を確認して、もう一度お試しください。',
      'Export stopped. Check write access and available space, then try again.',
    );
  }
  // 途中まで復元できた件数や、MCPの上書きを防いだ場合の案内はそのまま残す。
  return userErrorMessage(
    error,
    uiText('バックアップを処理できませんでした。', 'Couldn’t process the backup.'),
  );
}

export function backupControls(panel: HTMLElement, { refresh }: LibraryView, transfer = cardTransfer) {
  const date = () => new Date().toISOString().slice(0, 10);
  const result = el('p', 'import-result backup-result');
  const status = el('p', 'import-result');
  result.id = 'transfer-export-status';
  status.id = 'transfer-import-status';
  for (const target of [result, status]) {
    target.setAttribute('role', 'status');
    target.setAttribute('aria-atomic', 'true');
  }
  const file = el('input');
  const inspection = inspectBackupControl();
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
  );
  const { picker, choose, chooseFolder } = migration;
  migration.setDisabled(isDemo);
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
  const extras = shortcutChoice('backup-shortcuts');
  const exports = el('div');
  const formats = el('div', 'export-actions');

  const report: Report = (operation, message, state) => {
    const importing = operation === 'import' || operation === 'undo';
    const target = importing ? status : result;
    const other = importing ? result : status;
    const busy = state === 'busy';
    other.textContent = '';
    target.textContent = message;
    target.dataset.state = state;
    file.disabled =
      backup.disabled =
      encrypted.disabled =
      offline.disabled =
      extras.input.disabled =
        busy || isDemo;
    migration.setDisabled(busy || isDemo);
    for (const control of inspection.querySelectorAll<HTMLInputElement | HTMLButtonElement>('button,input'))
      control.disabled = busy || inspection.getAttribute('aria-busy') === 'true';
    showUndo(busy);
    for (const btn of exports.querySelectorAll('button')) btn.disabled = busy;
    const control = { import: file, undo: undoButton, backup, encrypted, html: offline, export: exports }[
      operation
    ];
    if (busy) control.setAttribute('aria-busy', 'true');
    else control.removeAttribute('aria-busy');

    // 閉じたタブの結果だけトーストに回し、同じ内容を二度読み上げない。
    if (!busy && !target.isConnected) toast(message, state === 'error');
  };

  // 画像を含む全件の読み込みが並行して走らないよう、各形式の書き出しにも同じ制御を使う。
  async function run(operation: Operation, initial: string, work: (progress: Progress) => Promise<string>) {
    if (isDemo && operation !== 'export') return;
    if (library.transferring) {
      file.value = '';
      picker.value = '';
      toast(uiText('バックアップの処理が終わるまでお待ちください。', 'Wait for the backup to finish.'));
      return;
    }

    const focused = [
      file,
      choose,
      chooseFolder,
      migration.bookmarks.direct,
      migration.bookmarks.preview,
      backup,
      encrypted,
      offline,
      ...exports.querySelectorAll('button'),
    ].find((node) => node === document.activeElement);
    const job = { operation, report, message: initial };
    active = job;
    if (operation === 'import') recentMigration = [];
    library.transferring = true;
    try {
      job.report(operation, initial, 'busy');
      let lastUpdate = performance.now();
      const message = await work((text, phaseChanged) => {
        job.message = text;
        // 細かな件数を読み上げ続けない。処理の切り替わりと完了はすぐ伝える。
        if (!phaseChanged && performance.now() - lastUpdate < 750) return;
        lastUpdate = performance.now();
        job.report(operation, text, 'busy');
      });
      job.report(operation, message, 'done');
    } catch (error) {
      rememberFailure(error);
      job.report(operation, transferError(error, operation), 'error');
    } finally {
      active = undefined;
      library.transferring = false;
      panelUpdates.protection?.();
      // 同じファイルでの再試行を可能にし、処理中に移動したフォーカスは奪わない。
      file.value = '';
      picker.value = '';
      if (focused?.isConnected && document.activeElement === document.body)
        focused.focus({ preventScroll: true });
    }
  }

  function exportLibrary(format: 'backup' | 'html' | 'encrypted') {
    void run(format, uiText('バックアップを準備しています…', 'Preparing backup…'), async (progress) => {
      const html = format === 'html';
      const password = format === 'encrypted' ? await backupPassword(true) : undefined;
      if (format === 'encrypted' && password === undefined)
        return uiText('キャンセルしました。', 'Canceled.');
      const name = 'truefav-' + date() + (html ? '.html' : format === 'encrypted' ? '.tfbackup' : '.jsonl');
      const stats = await saveBackup(
        name,
        (n) => {
          progress(uiText('書き出し中… {0}件を処理しました。', 'Exporting… {0} processed.', count(n)));
        },
        html,
        extras.input.checked,
        password,
      );
      if (!stats) return uiText('キャンセルしました。', 'Canceled.');
      if ('download' in stats)
        return uiText(
          'カード{0}件のダウンロードを開始しました。保存先でファイルを確認してください。',
          'Download started for {0} cards. Check your downloads for the file.',
          count(stats.count),
        );
      if (html)
        return uiText(
          '閲覧用HTMLにカード{0}件を保存しました。ブラウザで開くと閲覧や復元用JSONLの保存ができます。',
          'Offline HTML saved ({0} cards). Open it in your browser to read or save a restore JSONL.',
          count(stats.count),
        );
      return uiText(
        'カード{0}件、記事本文{1}件を書き出しました。',
        'Export complete. Cards ({0}) · Articles ({1})',
        count(stats.count),
        count(stats.articles),
      );
    });
  }

  const encrypted = button(
    uiText('暗号化してバックアップ', 'Create encrypted backup'),
    'button primary',
    () => exportLibrary('encrypted'),
    'lock',
  );
  encrypted.id = 'export-encrypted-backup';
  const backup = button(
    uiText('本文を含めてバックアップ', 'Back up with article text'),
    'button secondary',
    () => exportLibrary('backup'),
    'download',
  );
  backup.id = 'export-jsonl-backup';
  const offline = button(
    uiText('オフライン閲覧用HTMLを保存', 'Save offline HTML'),
    'button secondary',
    () => exportLibrary('html'),
    'download',
  );
  backup.disabled = encrypted.disabled = offline.disabled = extras.input.disabled = isDemo;
  encrypted.setAttribute('aria-describedby', 'backup-security ' + result.id);
  backup.setAttribute('aria-describedby', result.id);
  const offlineHint = el(
    'p',
    'field-hint',
    uiText(
      'HTMLをブラウザで開くと、オフラインでカードを検索し、保存済みの本文や添付画像を読めます。復元用JSONLを含むため、非公開の場所に保管してください。大容量の場合はJSONLでの保存をおすすめします。',
      'Open this HTML file in a browser to search your cards and read saved articles and attachments offline. It includes a restore JSONL. Keep it private. For large libraries, use JSONL directly.',
    ),
  );
  offlineHint.id = 'offline-viewer-hint';
  offline.setAttribute('aria-describedby', offlineHint.id + ' ' + result.id);
  const backupActions = el('div', 'backup-actions');
  backupActions.append(encrypted, backup, offline);
  const security = el(
    'p',
    'panel-description',
    uiText(
      '記事本文、添付画像、メモ、タグを保存します。パスワードで保護できるのは暗号化バックアップ（.tfbackup）です。通常のJSONL、閲覧用HTML、その他の書き出しは暗号化されないため、保管場所にご注意ください。',
      'Save article text, attachments, notes and tags. Choose an encrypted backup (.tfbackup) for password protection. Standard JSONL, offline HTML and other exports are unencrypted. Store them privately.',
    ),
  );
  security.id = 'backup-security';

  // 添付画像はJSON内で文字列になる。元の画像ファイルとは容量が異なるので、文字列の長さで見積もる。
  let imageBytes = 0,
    imageCount = 0;
  for (const post of library.posts) {
    const summary = attachmentSummary(post);
    if (!summary) continue;
    imageBytes += summary.bytes;
    imageCount += summary.count;
  }
  const imageSize =
    imageBytes < 1024 ** 2
      ? Math.ceil(imageBytes / 1024) + ' KiB'
      : (imageBytes / 1024 ** 2).toFixed(1) + ' MiB';

  panel.append(
    el('h3', 'panel-title', uiText('コレクションのバックアップ', 'Library backup')),
    ...(imageCount
      ? [
          el(
            'p',
            'panel-description',
            uiText(
              '添付画像 {0}枚（JSONL内で約{1}）',
              'Attached images ({0}) · About {1} in JSONL',
              count(imageCount),
              imageSize,
            ),
          ),
        ]
      : []),
    security,
    extras.label,
    backupActions,
    offlineHint,
    result,
    el(
      'p',
      'field-hint',
      uiText(
        '元サイトの画像・動画はURLのみ。接続情報と端末の設定は含みません。',
        'External images and videos are links only. Credentials and device preferences are excluded.',
      ),
    ),
  );

  const labels = transfer.formats.map((format) => format.label);
  for (const { label, extension, mimeType } of transfer.formats) {
    const exportButton = button(
      label + uiText('で書き出す', ' export'),
      'button secondary',
      () =>
        void run(
          'export',
          uiText('{0}の書き出しを準備しています…', 'Preparing {0} export…', label),
          async () => {
            // JSON・CSVにも実際の添付を含める。デモから端末のカードを読み出さない。
            const rows = !isDemo && library.posts.some(hasDeferredImages) ? await listPosts() : library.posts;
            const text = transfer.exportData(rows, extension);

            // 書き出せてもTrueFavに再び取り込めない大きさなら、先に確認する。
            if (text.length > IMPORT_CHAR_LIMIT || rows.length > IMPORT_ROW_LIMIT) {
              if (
                !confirm(
                  uiText('このデータは', 'This library exceeds the ') +
                    label +
                    uiText(
                      'の取り込み上限を超えます。復元には「本文を含めてバックアップ」でJSONLを保存してください。閲覧用に',
                      ' import limit. Back up with article text for a restorable JSONL file. Export a read-only copy in ',
                    ) +
                    label +
                    uiText('を書き出しますか？', '?'),
                )
              )
                return uiText('キャンセルしました。', 'Canceled.');
            }

            download(text, 'truefav-' + date() + '.' + extension, mimeType);
            return label + uiText('を書き出しました', ' exported');
          },
        ),
      'download',
    );
    exportButton.setAttribute('aria-describedby', result.id);
    formats.append(exportButton);
  }

  if (labels.length) {
    const names = formatList(labels, uiText('・', ' and '));
    const hint =
      labels.length === 1
        ? uiText(
            '{0}は添付画像を含み、記事の検索用本文は含みません。画像が多い場合はJSONLをお使いください。',
            '{0} includes attachments but omits searchable article bodies. Use JSONL for large image collections.',
            names,
          )
        : uiText(
            '{0}は添付画像を含み、記事の検索用本文は含みません。画像が多い場合はJSONLをお使いください。',
            '{0} include attachments but omit searchable article bodies. Use JSONL for large image collections.',
            names,
          );
    exports.append(formats, el('p', 'field-hint', hint));
  }

  const markdown = button(
    uiText('Markdownで書き出す（ZIP）', 'Export Markdown (ZIP)'),
    'button secondary',
    () =>
      void run(
        'export',
        uiText('{0}の書き出しを準備しています…', 'Preparing {0} export…', 'Markdown'),
        async (progress) => {
          const archive = await exportMarkdown(library.posts, loadAttachments, (n) => {
            progress(uiText('書き出し中… {0}件を処理しました。', 'Exporting… {0} processed.', count(n)));
          });
          if (!archive) return uiText('書き出すメモがありません。', 'No notes to export.');
          download(archive.file, 'truefav-notes-' + date() + '.zip', archive.file.type);
          return uiText(
            'メモ{0}件のダウンロードを開始しました。ZIPを展開して開いてください。',
            'Markdown download started ({0} notes). Unzip the file before opening it.',
            count(archive.count),
          );
        },
      ),
    'download',
  );
  markdown.id = 'export-markdown';
  const markdownHint = el(
    'p',
    'field-hint',
    uiText(
      'ZIPを展開すると、Obsidianなどでメモを1件ずつ開けます。URLなしメモとカードのメモに、マイタグ、元のリンク、添付画像を含めます。復元にはJSONLをお使いください。',
      'Unzip to open each note in Obsidian or another editor. Includes standalone notes, card notes, my tags, source links and attached images. Use JSONL to restore your library.',
    ),
  );
  markdownHint.id = 'export-markdown-hint';
  markdown.setAttribute('aria-describedby', markdownHint.id + ' ' + result.id);
  const markdownActions = el('div', 'field-hint');
  markdownActions.append(markdown);
  exports.append(markdownActions, markdownHint);
  panel.append(exports);

  panel.append(
    el('hr', 'section-divider'),
    el('h3', 'panel-title', uiText('データを取り込む', 'Import data')),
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
  const accepted = formatList(
    [...new Set(['.tfbackup', 'JSONL', 'HTML', 'ENEX', ...labels, 'CSV'])],
    uiText('・', ' or '),
  );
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
    '.tfbackup',
    '.jsonl',
    '.html',
    '.htm',
    '.enex',
    ...new Set([...extensions, '.csv', 'text/html', ...mimeTypes, 'text/csv']),
  ].join(',');
  file.setAttribute('aria-label', uiText('取り込む{0}ファイル', '{0} file to import', accepted));
  file.disabled = isDemo;

  file.setAttribute('aria-describedby', sharing.id + ' ' + status.id);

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

  file.addEventListener('change', () => {
    const picked = file.files?.[0];
    if (!picked) return;
    void run('import', uiText('ファイルを確認しています…', 'Checking file…'), async (progress) => {
      const name = picked.name.toLowerCase();
      const opened = await openBackupFile(picked);
      if (!opened) return uiText('取り込みをキャンセルしました。', 'Import canceled.');
      if (opened !== picked) {
        const restored = await restoreLibrary(opened, confirmBackupRestore, progress);
        if (!restored) return uiText('取り込みをキャンセルしました。', 'Import canceled.');
        await refresh();
        return restored;
      }
      // 拡張子だけで移行データと判断せず、先頭行が一致したときだけ選択画面へ進む。
      if (name.endsWith('.csv')) {
        const header = await picked.slice(0, 8192).text();
        const kind = detectMigrationCsv(header);
        if (kind) return importSelection(kind, [picked], progress);
      }
      let message: string;
      const html = /\.html?$/.test(name);
      // ブラウザが書き出したブックマークだけを別の形式として扱う。
      // 閲覧用HTMLの検査に失敗しても、そのままリンクの取り込みには回さない。
      const bookmarks =
        html && /^\s*<!DOCTYPE\s+NETSCAPE-Bookmark-file-1\s*>/i.test(await picked.slice(0, 4096).text());
      if (name.endsWith('.jsonl') || (html && !bookmarks)) {
        const content = html ? await extractOfflineBackup(picked) : picked;
        const restored = await restoreLibrary(content, confirmBackupRestore, progress);
        if (!restored) return uiText('取り込みをキャンセルしました。', 'Import canceled.');
        message = restored;
      } else if (bookmarks || name.endsWith('.enex')) {
        return importSelection(bookmarks ? 'bookmarks' : 'enex', [picked], progress);
      } else {
        // ファイル選択欄の絞り込みを外した場合も、未登録の形式は読み込まない。
        const format = transfer.formatForFile(name);
        if (picked.size > 100_000_000)
          throw new UserError(
            uiText(
              '大きなデータの移行には本文を含むJSONLを使ってください。',
              'For large libraries, use a JSONL backup with article text.',
            ),
          );

        const { imported, skipped } = await transfer.importData(await picked.text(), format.extension);
        message = skipped
          ? uiText(
              '{0}件を取り込みました（{1}件をスキップ）。',
              'Imported ({0}) · Skipped ({1})',
              count(imported),
              count(skipped),
            )
          : uiText('{0}件を取り込みました。', 'Imported ({0})', count(imported));
      }

      await refresh();
      return message;
    });
  });

  upload.append(file);
  panel.append(sharing, upload, migration.panel, status, undo);
  if (active) {
    active.report = report;
    report(active.operation, active.message, 'busy');
  }
}
