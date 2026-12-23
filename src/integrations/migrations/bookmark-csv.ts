import { uiText } from '../../lib/i18n';
import { detectMigrationCsv, parseMigrationCsv, type MigrationCsvKind } from '../../lib/migration-csv';
import { readMigrationText } from '../../lib/migration-file';
import type { MigrationSource } from './source';

const csv = '.csv,text/csv';

function csvNotice() {
  return uiText(
    'タイトルと保存日を引き継ぎます。画像やハイライトは取り込みません。',
    'Titles and saved dates are kept. Images and highlights are excluded.',
  );
}

function csvHint() {
  return uiText(
    'Raindrop.ioはコレクション別、Pocketはタグ別に選べます。書き出し済みのCSV（UTF-8）を選んでください。',
    'Select collections from Raindrop.io or tags from Pocket using a previously exported UTF-8 CSV.',
  );
}

async function readCsv(file: File, expected: MigrationCsvKind) {
  const parsed = parseMigrationCsv(await readMigrationText(file, false));
  if (parsed.kind !== expected) throw new SyntaxError();
  return parsed;
}

export const raindrop: MigrationSource = {
  accept: csv,
  detect: { extensions: ['.csv'], matches: (header) => detectMigrationCsv(header) === 'raindrop' },
  groupBy: 'collections',
  notices: () => [
    csvNotice(),
    uiText(
      'メモ（note）と概要（excerpt）はカードのメモにまとめます。',
      'The note and excerpt fields are combined in the card’s note.',
    ),
  ],
  label: () => uiText('Raindrop.ioからブックマークを取り込む', 'Import bookmarks from Raindrop.io'),
  hint: csvHint,
  read: ([file]) => readCsv(file, 'raindrop'),
};

export const pocket: MigrationSource = {
  accept: csv,
  detect: { extensions: ['.csv'], matches: (header) => detectMigrationCsv(header) === 'pocket' },
  groupBy: 'articles',
  notices: () => [csvNotice()],
  label: () => uiText('Pocketから記事を取り込む', 'Import articles from Pocket'),
  hint: csvHint,
  read: ([file]) => readCsv(file, 'pocket'),
};
