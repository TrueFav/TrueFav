import type { TransferFormat } from '../integrations/formats/format';
import { attachmentSummary, hasDeferredImages } from '../lib/attachment-summary';
import { writeBackup } from '../lib/backup';
import { noteDownload, trackFile } from '../lib/backup-record';
import { listPosts, loadAttachments } from '../lib/client';
import { writeEncryptedBackup } from '../lib/encrypted-backup';
import { currentLanguage, uiText } from '../lib/i18n';
import { exportMarkdown } from '../lib/markdown-export';
import { writeOutsideMcpFile } from '../lib/mcp-export';
import { isNoteUrl } from '../lib/note-url';
import { writeOfflineHtml } from '../lib/offline-viewer';
import { openedProfile } from '../lib/profile-context';
import { cardTransfer, IMPORT_CHAR_LIMIT, IMPORT_ROW_LIMIT } from '../lib/transfer';
import { imageNoteCompatibilityNotice, pinBackupNotice, shortcutChoice } from './backup-flow';
import { backupPassword } from './backup-password';
import { button, download, el } from './elements';
import { isDemo, library } from './library-state';
import type { RunTransfer } from './transfer-panel';

const count = (n: number) => n.toLocaleString(currentLanguage());
const date = () => new Date().toISOString().slice(0, 10);

// 拡張子・書き込み方法・保存実績を同じ形式から選ぶ。暗号化形式はパスワードが必須。
type BackupFile = { extension: 'html' | 'jsonl' } | { extension: 'tfbackup'; password: string };

export type SaveReadingFile = (file: Blob, format: 'html' | 'markdown' | 'csv') => Promise<boolean>;

async function saveBackup(
  file: BackupFile,
  includeShortcuts: boolean,
  progress: (count: number) => void,
  save?: SaveReadingFile,
) {
  const name = 'truefav-' + date() + '.' + file.extension;
  const picker = save
    ? undefined
    : (
        window as Window & {
          showSaveFilePicker?: (options: { suggestedName: string }) => Promise<FileSystemFileHandle>;
        }
      ).showSaveFilePicker;
  const receipt = picker || save ? trackFile(file.extension) : undefined;
  const options = { includeShortcuts, record: receipt?.record };
  function write(sink: (part: Blob) => Promise<void>) {
    if (file.extension === 'tfbackup')
      return writeEncryptedBackup(file.password, sink, progress, undefined, options);
    if (file.extension === 'html') return writeOfflineHtml(sink, progress, options);
    return writeBackup(sink, progress, undefined, undefined, options);
  }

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
  if (save && file.extension === 'html') {
    if (!(await save(new Blob(parts, { type: 'text/html;charset=utf-8' }), 'html'))) return;
    await receipt?.completed();
    return stats;
  }
  download(
    new Blob(parts),
    name,
    file.extension === 'html' ? 'text/html;charset=utf-8' : 'application/octet-stream',
  );
  await noteDownload();
  return { ...stats, download: true };
}

function backupWriter(run: RunTransfer, extras: HTMLInputElement, save?: SaveReadingFile) {
  return function exportLibrary(format: 'backup' | 'html' | 'encrypted') {
    void run(format, uiText('バックアップを準備しています…', 'Preparing backup…'), async (progress) => {
      let file: BackupFile;
      if (format === 'encrypted') {
        const password = await backupPassword(true);
        if (password === undefined) return uiText('キャンセルしました。', 'Canceled.');
        file = { extension: 'tfbackup', password };
      } else {
        file = { extension: format === 'html' ? 'html' : 'jsonl' };
      }

      const stats = await saveBackup(
        file,
        extras.checked,
        (n) => {
          progress(uiText('書き出し中… {0}件を処理しました。', 'Exporting… {0} processed.', count(n)));
        },
        save,
      );
      if (!stats) return uiText('キャンセルしました。', 'Canceled.');
      if ('download' in stats)
        return uiText(
          'カード{0}件のダウンロードを開始しました。保存先でファイルを確認してください。',
          'Download started for {0} cards. Check your downloads for the file.',
          count(stats.count),
        );
      if (file.extension === 'html')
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
  };
}

function offlineControl(result: HTMLParagraphElement, onClick: () => void) {
  const offline = button(
    uiText('オフライン閲覧用HTMLを保存', 'Save offline HTML'),
    'button secondary',
    onClick,
    'download',
  );
  offline.id = 'export-html';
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
  return { offline, offlineHint };
}

// バックアップは常に利用できる。JSONやCSVの登録を外しても復元用の保存手段を残す。
function appendBackups(
  panel: HTMLElement,
  result: HTMLParagraphElement,
  run: RunTransfer,
  plain?: HTMLDetailsElement,
) {
  const extras = shortcutChoice('backup-shortcuts');

  const exportLibrary = backupWriter(run, extras.input);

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
  const { offline, offlineHint } = offlineControl(result, () => exportLibrary('html'));
  backup.disabled = encrypted.disabled = offline.disabled = extras.input.disabled = isDemo;
  encrypted.setAttribute('aria-describedby', 'backup-security ' + result.id);
  backup.setAttribute('aria-describedby', result.id);
  const backupActions = el('div', 'backup-actions');
  backupActions.append(encrypted);
  const plainActions = plain ? el('div', 'backup-actions') : backupActions;
  plainActions.append(backup, offline);
  const security = el(
    'p',
    'panel-description',
    uiText(
      '記事本文、添付画像、メモ、タグを保存します。パスワードで保護できるのは暗号化バックアップ（.tfbackup）です。通常のJSONL、閲覧用HTML、その他の書き出しは暗号化されないため、保管場所にご注意ください。',
      'Save article text, attachments, notes and tags. Choose an encrypted backup (.tfbackup) for password protection. Standard JSONL, offline HTML and other exports are unencrypted. Store them privately.',
    ),
  );
  security.id = 'backup-security';

  panel.append(
    el('h3', 'panel-title backup-heading', uiText('コレクションのバックアップ', 'Library backup')),
  );
  if (openedProfile())
    panel.append(
      el(
        'p',
        'notice',
        plain
          ? uiText(
              'この一覧だけを保存します。ロックした一覧には、ファイル用のパスワードを設定できる暗号化バックアップをおすすめします。',
              'This backup covers only the open profile. For a locked profile, choose an encrypted backup and set a password for the file.',
            )
          : uiText(
              'この一覧だけを保存します。メインの自動バックアップには含まれません。',
              'This backup covers only the open profile. Automatic backups of Main do not include it.',
            ),
      ),
    );
  appendAttachmentSize(panel);
  if (plain) plain.append(plainActions, offlineHint);
  panel.append(
    security,
    el('p', 'field-hint', pinBackupNotice()),
    extras.label,
    backupActions,
    plain ?? offlineHint,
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

  return { backup, encrypted, html: offline, shortcuts: extras.input };
}

// 添付画像はJSON内で文字列になる。元の画像ファイルとは容量が異なるので、文字列の長さで見積もる。
function appendAttachmentSize(panel: HTMLElement) {
  let hasImageNotes = false;
  let imageBytes = 0,
    imageCount = 0;
  for (const post of library.posts) {
    const summary = attachmentSummary(post);
    if (!summary) continue;
    if (isNoteUrl(post.url)) hasImageNotes = true;
    imageBytes += summary.bytes;
    imageCount += summary.count;
  }
  if (!imageCount) return;
  if (hasImageNotes) panel.append(imageNoteCompatibilityNotice());
  const imageSize =
    imageBytes < 1024 ** 2
      ? Math.ceil(imageBytes / 1024) + ' KiB'
      : (imageBytes / 1024 ** 2).toFixed(1) + ' MiB';

  panel.append(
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
  );
}

async function exportCards(
  transfer: typeof cardTransfer,
  { label, extension, mimeType }: TransferFormat,
  save?: SaveReadingFile,
) {
  // JSON・CSVにも実際の添付を含める。デモから端末のカードを読み出さない。
  const rows = !isDemo && library.posts.some(hasDeferredImages) ? await listPosts() : library.posts;
  const text = transfer.exportData(rows, extension);

  // 書き出せてもTrueFavに再び取り込めない大きさなら、先に確認する。
  if (text.length > IMPORT_CHAR_LIMIT || rows.length > IMPORT_ROW_LIMIT) {
    const approved = confirm(
      uiText('このデータは', 'This library exceeds the ') +
        label +
        uiText(
          'の取り込み上限を超えます。復元には「本文を含めてバックアップ」でJSONLを保存してください。閲覧用に',
          ' import limit. Back up with article text for a restorable JSONL file. Export a read-only copy in ',
        ) +
        label +
        uiText('を書き出しますか？', '?'),
    );
    if (!approved) return uiText('キャンセルしました。', 'Canceled.');
  }

  if (save && extension === 'csv') {
    if (!(await save(new Blob([text], { type: mimeType }), extension)))
      return uiText('キャンセルしました。', 'Canceled.');
  } else download(text, 'truefav-' + date() + '.' + extension, mimeType);
  return label + uiText('を書き出しました', ' exported');
}

// 読み込みにも使う登録表から、配布版に含まれる形式だけを用意する。
function appendFormatButtons(
  exports: HTMLElement,
  transfer: typeof cardTransfer,
  names: string,
  result: HTMLParagraphElement,
  run: RunTransfer,
  single?: { format: 'csv'; save?: SaveReadingFile },
) {
  const available = single
    ? transfer.formats.filter((format) => format.extension === single.format)
    : transfer.formats;
  if (!available.length) return;
  const formats = el('div', 'export-actions');
  for (const format of available) {
    const exportButton = button(
      format.label + uiText('で書き出す', ' export'),
      'button secondary',
      () =>
        void run(
          'export',
          uiText('{0}の書き出しを準備しています…', 'Preparing {0} export…', format.label),
          () => exportCards(transfer, format, single?.save),
        ),
      'download',
    );
    exportButton.setAttribute('aria-describedby', result.id);
    if (single) exportButton.id = 'export-' + format.extension;
    formats.append(exportButton);
  }

  const hint =
    available.length === 1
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

function appendMarkdown(
  exports: HTMLElement,
  result: HTMLParagraphElement,
  run: RunTransfer,
  save?: SaveReadingFile,
) {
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
          if (save)
            return (await save(archive.file, 'markdown'))
              ? uiText('書き出しが完了しました。', 'Export complete.')
              : uiText('キャンセルしました。', 'Canceled.');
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
}

function exportGuard(run: RunTransfer) {
  const plain = openedProfile()?.locked ? el('details', 'profile-plain-exports') : undefined;
  if (plain)
    plain.append(el('summary', '', uiText('暗号化しない形式で書き出す', 'Export without encryption')));

  // 新たに登録された書き出し形式にも、保存先を選ぶ前に同じ確認を適用する。
  const checked: RunTransfer = (operation, initial, work) =>
    run(operation, initial, (progress) => {
      if (
        plain &&
        operation !== 'encrypted' &&
        !window.confirm(
          uiText(
            'このファイルは暗号化されません。プロファイルをロックしても、ファイルを開ける人は内容を読めます。書き出しますか？',
            'This file will be unencrypted. Anyone with access can read it even when the profile is locked. Export anyway?',
          ),
        )
      )
        return Promise.resolve(uiText('キャンセルしました。', 'Canceled.'));
      return work(progress);
    });

  return { plain, checked };
}

// バックアップ用の画面とファイル選択を端末が受け持つときも、確認・出力対象・形式は同じ。
export function appendReadingFiles(
  panel: HTMLElement,
  result: HTMLParagraphElement,
  run: RunTransfer,
  save?: SaveReadingFile,
) {
  const { plain, checked } = exportGuard(run);
  const extras = shortcutChoice('backup-shortcuts');
  const write = backupWriter(checked, extras.input, save);
  const { offline, offlineHint } = offlineControl(result, () => write('html'));
  const container = plain ?? panel;
  container.append(extras.label, offline, offlineHint);
  appendMarkdown(container, result, checked, save);
  appendFormatButtons(container, cardTransfer, 'CSV', result, checked, { format: 'csv', save });
  if (plain) panel.append(plain);
}

export function appendExports(
  panel: HTMLElement,
  transfer: typeof cardTransfer,
  names: string,
  run: RunTransfer,
) {
  const result = el('p', 'import-result backup-result');
  result.id = 'transfer-export-status';

  const { plain, checked } = exportGuard(run);
  const { backup, encrypted, html, shortcuts } = appendBackups(panel, result, checked, plain);
  const exports = el('div');
  appendFormatButtons(exports, transfer, names, result, checked);
  appendMarkdown(exports, result, checked);
  (plain ?? panel).append(exports);

  const exportButtons = [...exports.querySelectorAll('button')];
  function setBusy(busy: boolean) {
    // デモでは架空のデータだけを書き出せる。保存領域を読むバックアップは無効にする。
    for (const control of [backup, encrypted, html, shortcuts]) control.disabled = busy || isDemo;
    for (const button of exportButtons) button.disabled = busy;
  }

  return {
    status: result,
    controls: { backup, encrypted, html, export: exports },
    focusTargets: [backup, encrypted, html, ...exportButtons],
    setBusy,
  };
}
