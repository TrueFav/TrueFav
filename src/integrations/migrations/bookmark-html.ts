import { parseBookmarksHtml, parseHatenaBookmarks } from '../../lib/bookmarks-import';
import { uiText } from '../../lib/i18n';
import { readMigrationText } from '../../lib/migration-file';
import type { MigrationSource } from './source';

const html = '.html,.htm,text/html';

export const bookmarks: MigrationSource = {
  accept: html,
  detect: {
    extensions: ['.html', '.htm'],
    matches: (header) => /^\s*<!DOCTYPE\s+NETSCAPE-Bookmark-file-1\s*>/i.test(header.slice(0, 4096)),
  },
  // HTMLの選択欄から読み込んでも、はてなの非公開の印を見落とさない。
  async refine(file) {
    const header = await file.slice(0, 16384).text();
    if (/<title>\s*(?:はてなブックマーク|hatena(?:::|\s+)bookmark)/i.test(header)) return 'hatena';
  },
  displayName: () => uiText('ブラウザのブックマーク', 'Browser bookmarks'),
  groupBy: 'folders',
  label: () => uiText('ブラウザからブックマークを取り込む', 'Import browser bookmarks'),
  hint: () =>
    uiText(
      'ブラウザから書き出したHTMLを選びます。フォルダーごとに選べます。',
      'Choose an HTML bookmark export from your browser. You can select folders.',
    ),
  async read([file]) {
    return parseBookmarksHtml(await readMigrationText(file, false), { includeFolderIds: true });
  },
};

export const hatena: MigrationSource = {
  notices: () => [
    uiText(
      'コメントはメモに残します。非公開の印がある項目は除きます。',
      'Comments are kept as notes. Items marked private are skipped.',
    ),
  ],
  accept: html,
  displayName: () => uiText('はてなブックマーク', 'Hatena Bookmark'),
  groupBy: 'links',
  label: () => uiText('はてなブックマークから取り込む', 'Import from Hatena Bookmark'),
  hint: () =>
    uiText(
      'ブックマークHTMLを選ぶと、タグで絞り込めます。コメントはメモに残します。',
      'Choose a bookmark HTML file to filter by tag and keep comments as notes.',
    ),
  async read([file]) {
    return parseHatenaBookmarks(await readMigrationText(file, false));
  },
};
