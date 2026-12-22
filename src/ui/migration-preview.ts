import { currentLanguage, uiText } from '../lib/i18n';
import { migrationSource } from '../integrations/migrations';
import type { MigrationChoice, MigrationSummary } from '../lib/migration';
import { importSharingNotice } from './backup-flow';
import { button, el } from './elements';
import { migrationFilter } from './migration-filter';

const count = (value: number) => value.toLocaleString(currentLanguage());

function sourceLabels(kind: MigrationSummary['kind']) {
  const source = migrationSource(kind);
  const heading =
    kind === 'notion' ? uiText('Notionのリンクを取り込む', 'Import links from Notion') : source.label();
  switch (source.groupBy) {
    case 'files':
    case 'notes':
      return { heading, tags: uiText('タグをマイタグに取り込む', 'Import note tags as my tags') };
    case 'articles':
      return { heading, tags: uiText('記事のタグをマイタグに取り込む', 'Import article tags as my tags') };
    case 'links':
      return { heading, tags: uiText('タグをマイタグに取り込む', 'Import link tags as my tags') };
    case 'collections':
      return {
        heading,
        tags: uiText(
          'コレクション名とタグをマイタグに取り込む',
          'Import collection names and tags as my tags',
        ),
      };
    case 'folders':
      return {
        heading,
        tags: uiText('フォルダー名とタグをマイタグに取り込む', 'Import folder names and tags as my tags'),
      };
  }
}

// 設定画面の転送状況を残したまま、取り込む内容を別のダイアログで確認する。
// 外部ファイル由来の文字列は、リンクやHTMLとして扱わない。
export function previewMigration(info: MigrationSummary, input?: 'chrome' | 'urls') {
  const overlay = el('dialog', 'dialog migration-preview');
  const heading = el('div', 'dialog-heading');
  const labels = sourceLabels(info.kind);
  const pasted = input === 'urls';
  const title = el('h2', '', pasted ? uiText('取り込む項目を確認', 'Review links') : labels.heading);
  title.id = 'migration-title';
  heading.append(title);
  overlay.setAttribute('aria-labelledby', title.id);
  const body = el('div', 'dialog-body');
  const footer = el('div', 'dialog-footer');
  overlay.append(heading, body, footer);

  const summary = el('div', 'migration-counts');
  const numbers = [];
  for (const [label, value] of [
    [uiText('新規追加', 'New items'), info.added],
    [uiText('登録済み・削除済み', 'Existing or deleted'), info.existing],
    [input ? uiText('重複', 'Duplicates') : uiText('ファイル内の重複', 'Duplicates in file'), info.repeated],
    [uiText('取り込み対象外', 'Unsupported items'), info.skipped + info.oversized],
  ] as const) {
    const item = el('div');
    const number = el('strong', '', count(value));
    numbers.push(number);
    item.append(number, el('span', '', label));
    summary.append(item);
  }
  body.append(summary);
  const imageCounts = el('p', 'migration-images');
  imageCounts.setAttribute('role', 'status');
  const explain = (message: string) => body.append(el('p', '', message));
  if (info.kind === 'keep') {
    explain(
      uiText(
        '本文とチェックリストを文字で保存します。ラベルはタグになります。ゴミ箱、添付ファイル、リマインダーは取り込みません。',
        'Text and checklists are saved as plain text. Labels become tags. Trash, attachments and reminders are excluded.',
      ),
    );
  } else if (info.kind === 'markdown') {
    explain(
      uiText(
        'ファイル名をタイトルにし、Markdownの本文、プロパティ、別名、相対パスを保存します。選んだファイルから参照される画像をメモごとに4枚まで添付します。外部の画像は取得しません。',
        'File names become titles. Markdown, properties, aliases and relative paths are kept. Only images linked from the selected files are attached, up to four per note. External images are never downloaded.',
      ),
    );
    if (info.added) body.append(imageCounts);
  } else if (info.kind === 'enex') {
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
  } else if (!['notes', 'files'].includes(migrationSource(info.kind).groupBy)) {
    if (info.kind === 'hatena')
      explain(
        uiText(
          'コメントはメモに残します。非公開の印がある項目は除きます。',
          'Comments are kept as notes. Items marked private are skipped.',
        ),
      );
    if (info.kind === 'raindrop' || info.kind === 'pocket') {
      explain(
        uiText(
          'タイトルと保存日を引き継ぎます。画像やハイライトは取り込みません。',
          'Titles and saved dates are kept. Images and highlights are excluded.',
        ),
      );
      if (info.kind === 'raindrop')
        explain(
          uiText(
            'メモ（note）と概要（excerpt）はカードのメモにまとめます。',
            'The note and excerpt fields are combined in the card’s note.',
          ),
        );
    }
    explain(
      uiText(
        'HTTP・HTTPSのリンクだけを保存します。同じページへのリンクは最初の1件にまとめます。',
        'Only HTTP and HTTPS links are imported. For links to the same page, the first entry is kept.',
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
  const markdown = info.kind === 'markdown';
  const offerTags = markdown ? info.hasMarkdownTags : !pasted && !!labels.tags;
  include.checked = !markdown && offerTags;
  const selected = new Set(info.groups.map(({ id }) => id));
  const submit = button('', 'button primary', () => {
    if (selected.size && !submit.disabled) overlay.close('import');
  });
  const [added, , repeated] = numbers;
  if (info.added) {
    if (!pasted) body.append(migrationFilter(info, selected, refresh));
    const omitted = el('p');
    if (labels.tags && offerTags) {
      const choice = el('label', 'migration-tags');
      choice.append(include, el('span', '', labels.tags));
      body.append(choice, omitted);
    }
    const examples = el('p', 'migration-example-title', uiText('追加予定のカード例', 'Sample of new cards'));
    const samples = el('ul', 'migration-samples');
    function refresh() {
      const current = info.preview(selected, include.checked);
      added.textContent = count(current.added);
      repeated.textContent = count(current.repeated);
      imageCounts.hidden = !current.images && !current.skippedImages;
      if (!imageCounts.hidden)
        imageCounts.textContent = uiText(
          'この端末の画像を{0}枚添付します。見つからない画像や未対応・上限を超えた画像は{1}枚です。',
          'Attaching {0} local images. Skipping {1} missing, unsupported or excess images.',
          count(current.images),
          count(current.skippedImages),
        );
      submit.disabled = !current.added;
      submit.textContent = uiText('{0}件を取り込む', 'Import {0} items', count(current.added));
      omitted.hidden = !include.checked || !current.omittedTags;
      if (!omitted.hidden)
        omitted.textContent = uiText(
          '1件32個・各80文字を超えるタグは省きます（{0}個）。',
          'Tags over 80 characters or beyond 32 per card are omitted ({0}).',
          count(current.omittedTags),
        );
      examples.hidden = samples.hidden = !current.added;
      samples.replaceChildren();
      for (const card of current.samples) {
        const li = el('li');
        li.append(el('strong', '', card.title));
        if (card.tags.length) li.append(el('span', '', card.tags.join(' · ')));
        samples.append(li);
      }
      samples.classList.toggle('without-tags', !include.checked);
    }
    include.addEventListener('change', refresh);
    refresh();
    body.append(examples, samples);
    body.append(
      el(
        'p',
        'migration-privacy',
        importSharingNotice() +
          (!offerTags
            ? ''
            : ' ' +
              uiText(
                '共有用タグが一致するとAIの共有対象になる場合があります。',
                'Matching tags may make imported cards available to AI.',
              )),
      ),
    );
  } else explain(uiText('新しく取り込めるデータはありません。', 'There are no new items to import.'));

  return new Promise<MigrationChoice | undefined>((resolve) => {
    const dismiss = button(
      info.added ? uiText('キャンセル', 'Cancel') : uiText('閉じる', 'Close'),
      'button secondary',
      () => overlay.close(),
    );
    dismiss.autofocus = true;
    footer.append(dismiss);
    if (info.added) footer.append(submit);
    overlay.addEventListener(
      'close',
      () => {
        overlay.remove();
        resolve(
          overlay.returnValue === 'import' && selected.size
            ? { tags: include.checked, groups: selected, ...(markdown && { markdownTags: include.checked }) }
            : undefined,
        );
      },
      { once: true },
    );
    document.body.append(overlay);
    overlay.showModal();
  });
}
