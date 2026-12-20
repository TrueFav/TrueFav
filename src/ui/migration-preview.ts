import { currentLanguage, uiText } from '../lib/i18n';
import type { MigrationSummary } from '../lib/migration';
import { importSharingNotice } from './backup-flow';
import { button, el } from './elements';

const count = (value: number) => value.toLocaleString(currentLanguage());

// 設定画面の転送状況を残したまま、取り込む内容を別のダイアログで確認する。
// 外部ファイル由来の文字列は、リンクやHTMLとして扱わない。
export function previewMigration(info: MigrationSummary) {
  const overlay = el('dialog', 'dialog migration-preview');
  const heading = el('div', 'dialog-heading');
  const title = el(
    'h2',
    '',
    info.kind === 'enex'
      ? uiText('Evernoteからメモを取り込む', 'Import notes from Evernote')
      : uiText('ブラウザからブックマークを取り込む', 'Import browser bookmarks'),
  );
  title.id = 'migration-title';
  heading.append(title);
  overlay.setAttribute('aria-labelledby', title.id);
  const body = el('div', 'dialog-body');
  const footer = el('div', 'dialog-footer');
  overlay.append(heading, body, footer);

  const summary = el('div', 'migration-counts');
  for (const [label, value] of [
    [uiText('新規追加', 'New items'), info.added],
    [uiText('登録済み・削除済み', 'Existing or deleted'), info.existing],
    [uiText('ファイル内の重複', 'Duplicates in file'), info.repeated],
    [uiText('取り込み対象外', 'Unsupported items'), info.skipped + info.oversized],
  ] as const) {
    const item = el('div');
    item.append(el('strong', '', count(value)), el('span', '', label));
    summary.append(item);
  }
  body.append(summary);
  const explain = (message: string) => body.append(el('p', '', message));
  if (info.kind === 'enex') {
    explain(
      uiText(
        '本文をプレーンテキストで保存し、元のURLがあれば末尾に残します。添付ファイルと暗号化部分は除きます。',
        'Notes are saved as plain text with the source URL when available. Attachments and encrypted sections are excluded.',
      ),
    );
    if (info.resources || info.encrypted)
      explain(
        uiText(
          '除外する添付ファイルは{0}件、暗号化部分は{1}か所です。元のファイルを保管してください。',
          '{0} attachments and {1} encrypted sections excluded. Keep your original file.',
          count(info.resources),
          count(info.encrypted),
        ),
      );
  } else {
    explain(
      uiText(
        'HTTP・HTTPSのリンクだけを保存します。同じURLは最初の1件にまとめます。',
        'Only HTTP and HTTPS links are imported. For repeated URLs, the first entry is kept.',
      ),
    );
  }
  if (info.oversized)
    explain(
      uiText(
        'タイトル2,048文字、メモ10万文字の上限を超える{0}件は取り込みません。',
        'Skipped {0} items exceeding 2,048 characters for a title or 100,000 for a note.',
        count(info.oversized),
      ),
    );
  const include = el('input');
  include.type = 'checkbox';
  include.checked = true;
  if (info.added) {
    const choice = el('label', 'migration-tags');
    choice.append(
      include,
      el(
        'span',
        '',
        info.kind === 'enex'
          ? uiText('タグをマイタグに取り込む', 'Import note tags as my tags')
          : uiText('フォルダー名とタグをマイタグに取り込む', 'Import folder names and tags as my tags'),
      ),
    );
    body.append(choice);
    if (info.omittedTags)
      explain(
        uiText(
          '1件32個・各80文字を超えるタグは省きます（{0}個）。',
          'Tags over 80 characters or beyond 32 per card are omitted ({0}).',
          count(info.omittedTags),
        ),
      );
    const samples = el('ul', 'migration-samples');
    for (const card of info.samples) {
      const li = el('li');
      li.append(el('strong', '', card.title));
      if (card.tags.length) li.append(el('span', '', card.tags.join(' · ')));
      samples.append(li);
    }
    include.addEventListener('change', () => samples.classList.toggle('without-tags', !include.checked));
    body.append(el('p', '', uiText('追加予定のカード例', 'Sample of new cards')), samples);
    body.append(
      el(
        'p',
        'migration-privacy',
        importSharingNotice() +
          ' ' +
          uiText(
            '共有用タグが一致するとAIの共有対象になる場合があります。',
            'Matching tags may make imported cards available to AI.',
          ),
      ),
    );
  } else explain(uiText('新しく取り込めるデータはありません。', 'There are no new items to import.'));

  return new Promise<{ tags: boolean } | undefined>((resolve) => {
    const dismiss = button(
      info.added ? uiText('キャンセル', 'Cancel') : uiText('閉じる', 'Close'),
      'button secondary',
      () => overlay.close(),
    );
    dismiss.autofocus = true;
    footer.append(dismiss);
    if (info.added)
      footer.append(
        button(uiText('{0}件を取り込む', 'Import {0} items', count(info.added)), 'button primary', () =>
          overlay.close('import'),
        ),
      );
    overlay.addEventListener(
      'close',
      () => {
        overlay.remove();
        resolve(overlay.returnValue === 'import' ? { tags: include.checked } : undefined);
      },
      { once: true },
    );
    document.body.append(overlay);
    overlay.showModal();
  });
}
