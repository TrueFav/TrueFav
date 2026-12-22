import type { ImportedLink as ImportedBookmark } from '../integrations/migrations/source';
import { safeUrl } from './validation';

export function isBookmarkUrl(url: string): boolean {
  return (
    /^https?:\/\//i.test(url) &&
    !/[\u0000-\u001f\u007f]/.test(url) &&
    !!safeUrl(url) &&
    new URL(url).hostname.replace(/\.$/, '') !== 'files.truefav.invalid'
  );
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decode(value: string): string {
  return value
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[\da-f]{1,6});/gi, (raw, key: string) => {
      if (!key.startsWith('#')) return entities[key.toLowerCase()];
      const n = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
      return n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : raw;
    })
    .trim();
}

function readBookmark(attributes: string, folders: string[]): ImportedBookmark | undefined {
  // ICONなどの大きな値は復号しない。別の属性の引用符内にある HREF も拾わない。
  const fields = new Map<string, string>();
  const attribute = /\s+([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/gy;
  for (const [, name, double, single, bare] of attributes.matchAll(attribute)) {
    const key = name.toLowerCase();
    if (['href', 'tags', 'add_date', 'description', 'private'].includes(key) && !fields.has(key))
      fields.set(key, decode(double ?? single ?? bare ?? ''));
  }

  // 元の公開範囲を引き継げないため、非公開指定がある項目は同期・AI共有の対象にしない。
  if (fields.has('private') && !/^(?:0|false)$/i.test(fields.get('private')!)) return;
  const url = fields.get('href') ?? '';
  if (!isBookmarkUrl(url)) return;
  const values = (fields.get('tags') ?? '').split(',', 50_001);
  if (values.length > 50_000) throw new SyntaxError();
  const tags = values.map((tag) => tag.trim()).filter(Boolean);
  const bookmark: ImportedBookmark = { url, title: '', tags, folders: folders.filter(Boolean) };

  const added = fields.get('add_date') ?? '';
  if (/^(?:\d{1,10}|\d{13})$/.test(added) && Number(added) > 0)
    bookmark.savedAt = new Date(Number(added) * (added.length === 13 ? 1 : 1000)).toISOString();
  const description = fields.get('description');
  if (description) bookmark.description = description;
  return bookmark;
}

export function parseBookmarksHtml(
  text: string,
  { includeFolderIds = false } = {},
): { bookmarks: ImportedBookmark[]; skipped: number } {
  // 通常のWebページやTrueFavの閲覧用HTMLからリンクを取り込まない。
  const header = /^\s*<!DOCTYPE\s+NETSCAPE-Bookmark-file-1\s*>/i.exec(text);
  if (!header) throw new SyntaxError();

  const bookmarks: ImportedBookmark[] = [];
  let skipped = 0;
  const folders: string[] = [];
  const folderIds: number[] = [];
  let pendingFolder: string | undefined;
  let hasList = false;
  let awaitingItem = false;
  let current: ImportedBookmark | undefined;
  let field = '';
  let content = '';

  // DDの終了タグは省略される。次の項目やリストが始まったところで説明を確定する。
  function finishField() {
    const value = decode(content);
    if (field === 'a' && current) current.title = value;
    if (field === 'h3') pendingFolder = value;
    if (field === 'dd' && current && value) current.description = value;
    field = '';
    content = '';
  }

  // HTMLをDOMに渡さず、画像・スクリプト・外部ページを読み込まない。
  const token = /<!--[\s\S]*?-->|<(\/?[a-z][\w:-]*)(?=\s|\/?>)((?:"[^"]*"|'[^']*'|[^"'<>])*)>|([^<]+)/iy;
  token.lastIndex = header[0].length;
  while (token.lastIndex < text.length) {
    const match = token.exec(text);
    if (!match) throw new SyntaxError();
    const [, name, attributes, plain] = match;
    if (!name) {
      if (plain && field) content += plain;
      continue;
    }

    const tag = name.toLowerCase();
    if (/^(script|style|title|textarea|iframe|template|noscript)$/.test(tag)) {
      const end = new RegExp('</' + tag + '\\s*>', 'ig');
      end.lastIndex = token.lastIndex;
      if (!end.test(text)) throw new SyntaxError();
      token.lastIndex = end.lastIndex;
      continue;
    }
    if (tag === 'br' && field) content += '\n';
    if (tag === '/' + field) {
      finishField();
      continue;
    }

    // DT直下の見出しとリンクだけを使う。説明文中のリンクは文字だけを残す。
    if (field !== 'dd' && (tag === 'a' || tag === 'h3')) {
      if (!awaitingItem) throw new SyntaxError();
      awaitingItem = false;
      field = tag;
      if (tag === 'a') {
        if (bookmarks.length + skipped >= 50_000) throw new SyntaxError();
        current = readBookmark(attributes, folders);
        if (current) {
          // 選択用に直上のDLの開始位置を使う。DLの外にある最上位リンクは0にまとめる。
          if (includeFolderIds) current.folderId = folderIds.at(-1) ?? 0;
          bookmarks.push(current);
        } else skipped++;
      }
      continue;
    }

    if (!['dt', '/dt', 'dd', 'dl', '/dl', 'hr'].includes(tag)) continue;
    if (field === 'a' || field === 'h3' || (awaitingItem && tag !== 'hr')) throw new SyntaxError();
    if (field === 'dd') finishField();
    awaitingItem = tag === 'dt';
    if (tag === '/dt') continue;
    if (tag === 'dd') {
      field = 'dd';
      continue;
    }

    // Safariでは最上位のDLが省略されることがある。無名のDLも閉じる位置だけは記録する。
    current = undefined;
    if (tag === 'dl') {
      if (folders.length >= 256) throw new SyntaxError();
      hasList = true;
      folders.push(pendingFolder ?? '');
      folderIds.push(match.index);
    } else if (tag === '/dl') {
      if (!folders.length) throw new SyntaxError();
      folders.pop();
      folderIds.pop();
    }
    pendingFolder = undefined;
  }

  if (folders.length || awaitingItem || field === 'a' || field === 'h3') throw new SyntaxError();
  if (!hasList && !bookmarks.length && !skipped) throw new SyntaxError();
  if (field === 'dd') finishField();
  return { bookmarks, skipped };
}

export function parseHatenaBookmarks(text: string) {
  const result = parseBookmarksHtml(text);
  for (const link of result.bookmarks) {
    // HTMLのTAGS属性と、コメント冒頭の[タグ]表記の両方を扱う。
    // 括弧で始まる文章を誤って削らないよう、コメント自体はメモにそのまま残す。
    const tags = new Set(link.tags.map((tag) => tag.normalize('NFC')));
    const prefix = /\[([^\[\]\r\n]{1,80})\]/gy;
    const comment = link.description ?? '';
    for (let m; (m = prefix.exec(comment)); ) {
      const tag = m[1].trim().normalize('NFC');
      if (tag) tags.add(tag);
      if (tags.size > 50_000) throw new SyntaxError();
    }
    link.tags = [...tags];
  }
  return result;
}
