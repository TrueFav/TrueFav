import { uiText } from '../../lib/i18n';
import { notionColumnNames, parseNotionCsv } from '../../lib/migration-csv';
import { readMigrationText } from '../../lib/migration-file';
import type { MigrationSource } from './source';

export const notion: MigrationSource = {
  accept: '.csv,text/csv',
  groupBy: 'links',
  previewTitle: () => uiText('Notionのリンクを取り込む', 'Import links from Notion'),
  label: () => uiText('NotionのCSVを取り込む', 'Import Notion CSV'),
  hint: () =>
    uiText(
      '「マークダウンとCSV」で書き出し、ZIPを展開します。リンクはデータベースのCSVを選び、ページは移行元でObsidian（Markdown）を選んでください。添付ファイルは除きます。',
      'Unzip the Markdown & CSV export. Choose the database CSV for links or switch to Obsidian (Markdown) for pages. Attachments are excluded.',
    ),
  async read([file], choose) {
    const text = await readMigrationText(file, false);
    const columns = await choose?.(notionColumnNames(text));
    if (columns) return parseNotionCsv(text, columns);
  },
};
