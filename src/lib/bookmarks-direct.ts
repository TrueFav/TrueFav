import type { ImportedLink } from '../integrations/migrations/source';
import { isBookmarkUrl } from './bookmarks-import';
import { uiText } from './i18n';
import { IMPORT_CHAR_LIMIT, IMPORT_ROW_LIMIT } from './transfer';
import { UserError } from './user-error';

export interface ImportedBookmarks {
  bookmarks: ImportedLink[];
  skipped: number;
}

function checkSize(characters: number, links: number) {
  if (characters > IMPORT_CHAR_LIMIT)
    throw new UserError(
      uiText(
        '1回に取り込めるのは添付を除いて2,500万文字までです。分けて書き出してください。',
        'Import up to 25 million characters excluding attachments. Export smaller files and try again.',
      ),
    );
  if (links > IMPORT_ROW_LIMIT)
    throw new UserError(uiText('1回の取り込みは50,000件までです。', 'Import up to 50,000 items at a time.'));
}

type ChromeBookmarkNode = chrome.bookmarks.BookmarkTreeNode;

export function parseChromeBookmarks(nodes: readonly ChromeBookmarkNode[]): ImportedBookmarks {
  const bookmarks: ImportedLink[] = [];
  let skipped = 0;
  let characters = 0;
  let nextFolder = 0;
  const folders: string[] = [];

  // ChromeのIDや最終閲覧時刻は取り込まない。同名・無名のフォルダーも別々に選べるようにする。
  function visit(branch: readonly ChromeBookmarkNode[], depth: number) {
    if (depth > 256) throw new SyntaxError();
    const folderId = nextFolder++;
    for (const node of branch) {
      const { url, title, dateAdded } = node;
      characters += title.length + (url?.length ?? 0);
      checkSize(characters, bookmarks.length + skipped + Number(url !== undefined));
      if (url === undefined) {
        const name = node.id === '0' ? '' : title.trim();
        if (name) folders.push(name);
        if (node.children) visit(node.children, depth + 1);
        if (name) folders.pop();
        continue;
      }
      if (!isBookmarkUrl(url)) {
        skipped++;
        continue;
      }

      const link: ImportedLink = { url, title: title.trim(), tags: [], folders: [...folders], folderId };
      if (dateAdded && dateAdded > 0 && dateAdded < 1e13) link.savedAt = new Date(dateAdded).toISOString();
      bookmarks.push(link);
    }
  }
  visit(nodes, 0);
  return { bookmarks, skipped };
}

export function parseBookmarkUrls(text: string): ImportedBookmarks {
  checkSize(text.length, 0);
  const bookmarks: ImportedLink[] = [];
  let skipped = 0;
  // 1行1件。文章中のリンクを拾ったり、同じ行の別のURLやメモをパスに含めたりしない。
  for (const [line] of text.matchAll(/[^\r\n]+/g)) {
    const url = line.trim();
    if (!url) continue;
    checkSize(text.length, bookmarks.length + skipped + 1);
    if (/[\s<>"\\]/.test(url) || !isBookmarkUrl(url)) skipped++;
    else bookmarks.push({ url, title: '', tags: [], folders: [] });
  }
  return { bookmarks, skipped };
}
