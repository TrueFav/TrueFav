import { parseBookmarksHtml, parseHatenaBookmarks } from '../../lib/bookmarks-import';
import { parseEnex } from '../../lib/enex-import';
import { uiText } from '../../lib/i18n';
import { parseMarkdownFiles } from '../../lib/markdown-import';
import {
  notionColumnNames,
  parseMigrationCsv,
  parseNotionCsv,
  type MigrationCsvKind,
} from '../../lib/migration-csv';
import { readMigrationText } from '../../lib/migration-file';
import catalog from './catalog.json';
import { keep } from './keep';
import type { MigrationSource } from './source';

const html = '.html,.htm,text/html';
const csv = '.csv,text/csv';
const csvReader =
  (kind: MigrationCsvKind): MigrationSource['read'] =>
  async ([file]) => {
    const parsed = parseMigrationCsv(await readMigrationText(file, false));
    if (parsed.kind !== kind) throw new SyntaxError();
    return parsed;
  };
const csvHint = () =>
  uiText(
    'Raindrop.ioはコレクション別、Pocketはタグ別に選べます。書き出し済みのCSV（UTF-8）を選んでください。',
    'Select collections from Raindrop.io or tags from Pocket using a previously exported UTF-8 CSV.',
  );

// 外部からコードを読み込まない。新しい移行元はこの表と catalog.json に同じIDで登録する。
const readers = {
  bookmarks: {
    accept: html,
    groupBy: 'folders',
    label: () => uiText('ブラウザからブックマークを取り込む', 'Import browser bookmarks'),
    hint: () =>
      uiText(
        'ブラウザから書き出したHTMLを選びます。フォルダーごとに選べます。',
        'Choose an HTML bookmark export from your browser. You can select folders.',
      ),
    read: async ([file]) =>
      parseBookmarksHtml(await readMigrationText(file, false), { includeFolderIds: true }),
  },
  enex: {
    accept: '.enex',
    groupBy: 'notes',
    label: () => uiText('Evernoteからメモを取り込む', 'Import notes from Evernote'),
    hint: () =>
      uiText(
        'Evernoteから書き出したENEXを選びます。タグごとに選べます。',
        'Choose an ENEX export from Evernote. You can select tags.',
      ),
    async read([file]) {
      const parsed = parseEnex(await readMigrationText(file, true));
      const notes = parsed.notes.map((note) => {
        const { sourceUrl, guid, body } = note;
        const memo = [body, sourceUrl && !body.split('\n').includes(sourceUrl) ? sourceUrl : '']
          .filter(Boolean)
          .join('\n\n');
        const identity = guid ? ['guid', guid] : ['content', note.created, note.title, memo];
        return { ...note, body: memo, identity };
      });
      return { ...parsed, notes };
    },
  },
  markdown: {
    accept: '.md,.markdown',
    multiple: true,
    groupBy: 'files',
    label: () => uiText('Markdownを取り込む', 'Import Markdown'),
    hint: () =>
      uiText(
        'Obsidianなどのメモを複数選べます。UTF-8の.md・.markdownファイルを1回に1,000件、合計50 MBまで取り込めます。',
        'Choose notes from Obsidian or other apps. Select up to 1,000 UTF-8 .md or .markdown files (50 MB total).',
      ),
    async read(files) {
      const parsed = await parseMarkdownFiles(files);
      return {
        ...parsed,
        notes: parsed.notes.map((note) => ({
          ...note,
          tags: [],
          identity: [note.originalTitle ?? note.title, note.body.trim()],
        })),
      };
    },
  },
  keep,
  notion: {
    accept: csv,
    groupBy: 'links',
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
  },
  raindrop: {
    accept: csv,
    groupBy: 'collections',
    label: () => uiText('Raindrop.ioからブックマークを取り込む', 'Import bookmarks from Raindrop.io'),
    hint: csvHint,
    read: csvReader('raindrop'),
  },
  pocket: {
    accept: csv,
    groupBy: 'articles',
    label: () => uiText('Pocketから記事を取り込む', 'Import articles from Pocket'),
    hint: csvHint,
    read: csvReader('pocket'),
  },
  hatena: {
    accept: html,
    groupBy: 'links',
    label: () => uiText('はてなブックマークから取り込む', 'Import from Hatena Bookmark'),
    hint: () =>
      uiText(
        'ブックマークHTMLを選ぶと、タグで絞り込めます。コメントはメモに残します。',
        'Choose a bookmark HTML file to filter by tag and keep comments as notes.',
      ),
    read: async ([file]) => parseHatenaBookmarks(await readMigrationText(file, false)),
  },
} satisfies Record<string, MigrationSource>;

export type MigrationId = keyof typeof readers;

export function isMigrationId(value: string): value is MigrationId {
  return Object.hasOwn(readers, value);
}

export function migrationSource(id: MigrationId): MigrationSource {
  return readers[id];
}

export const migrationCatalog = catalog.map(({ id, name, format }) => {
  if (!/^[a-z][a-z0-9-]*$/.test(id) || !isMigrationId(id)) throw new Error('Unknown migration source');
  return { id, name, format };
});
