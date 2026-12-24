import { uiText } from './i18n';
import { checkLocalFileFormat } from './local-file-formats';
import { UserError } from './user-error';

interface MarkdownNote {
  title: string;
  originalTitle?: string;
  body: string;
  fileName: string;
  updated?: string;
}

const memoLimit = 100_000;

// TrueFav の Markdown 書き出し時だけ、ファイル名とは別に「タイトルなし」を記録する。
export const emptyTitleProperty = 'truefav-title: ""';
const emptyTitleHeader = '---\n' + emptyTitleProperty + '\n';

function withoutEmptyTitle(body: string) {
  if (!body.startsWith(emptyTitleHeader)) return;
  const rest = body.slice(emptyTitleHeader.length);
  if (rest.startsWith('---\n\n')) return rest.slice(5);
  // 既存のプロパティやタグ、別名はそのまま本文に残す。
  if (/^(?:---|\.\.\.)[ \t]*$/m.test(rest)) return '---\n' + rest;
}

// 選択したルートの名前は保存しない。保管庫内の設定、プラグイン、ゴミ箱も読まない。
export function markdownPath(file: File) {
  const relative = file.webkitRelativePath;
  if (!relative) return file.name;
  const parts = relative.split('/');
  if (
    parts.length < 2 ||
    parts.at(-1) !== file.name ||
    parts.some((name) => !name.trim() || name.startsWith('.') || /[:\\\p{Cc}\p{Bidi_Control}]/u.test(name))
  )
    return;
  const path = parts.slice(1).join('/').normalize('NFC');
  if (path.length <= 2048) return path;
}

// プロパティから使うのは単純な文字列と配列だけ。参照、型指定、入れ子などは展開しない。
function values(text: string) {
  const result: string[] = [];
  let index = 0;
  const list = text.startsWith('[');
  if (list) index++;
  const space = () => {
    while (index < text.length && /\s/.test(text[index])) index++;
  };
  while (index < text.length) {
    space();
    if (list && text[index] === ']') break;
    const start = index;
    const quote = text[index];
    let value: string;
    if (quote === '"' || quote === "'") {
      index++;
      while (index < text.length) {
        if (quote === '"' && text[index] === '\\') index += 2;
        else if (quote === "'" && text.startsWith("''", index)) index += 2;
        else if (text[index] === quote) break;
        else index++;
      }
      if (text[index++] !== quote) return [];
      try {
        const token = text.slice(start, index);
        value = quote === '"' ? JSON.parse(token) : token.slice(1, -1).replaceAll("''", "'");
      } catch {
        return [];
      }
    } else {
      if ('#!&*|>{}[]'.includes(quote)) return [];
      while (index < text.length && !',]'.includes(text[index])) {
        if (text[index] === '#' && index > start && /\s/.test(text[index - 1])) break;
        index++;
      }
      value = text.slice(start, index);
      if (/[[{}]|:\s/.test(value)) return [];
    }
    value = value.trim().normalize('NFC');
    if (value && !/[\p{Cc}\p{Bidi_Control}]/u.test(value)) result.push(value);
    space();
    if (text[index] !== ',') break;
    index++;
  }
  if (list && text[index++] !== ']') return [];
  space();
  return index === text.length || text[index] === '#' ? result : [];
}

export function markdownProperties(body: string) {
  if (!body.startsWith('---')) return { aliases: [], tags: [] };
  const aliases = new Set<string>();
  const tags = new Set<string>();
  const lines = body.split('\n');
  if (/^---[ \t]*$/.test(lines[0])) {
    const end = lines.findIndex((line, i) => i > 0 && /^(?:---|\.\.\.)[ \t]*$/.test(line));
    let active: 'tags' | 'aliases' | undefined;
    for (let i = 1; i < end; ++i) {
      const line = lines[i];
      if (/^\s*(?:#|$)/.test(line)) continue;
      const key = /^(?:truefav-)?(tags?|aliases|alias)\s*:\s*(.*)$/i.exec(line);
      let text: string;
      if (key) {
        active = /^tag/i.test(key[1]) ? 'tags' : 'aliases';
        text = key[2].trim();
        if (!text || text.startsWith('#')) continue;
      } else {
        const item = /^\s*-\s+(.+)$/.exec(line);
        if (!active || !item) {
          active = undefined;
          continue;
        }
        text = item[1].trim();
      }
      for (const value of values(text)) {
        if (active === 'aliases') {
          if (value.length <= 256 && aliases.size < 32) aliases.add(value);
        } else {
          const tag = value.replace(/^#/, '');
          if (tag) tags.add(tag);
        }
      }
      if (key) active = undefined;
    }
  }
  return { aliases: [...aliases], tags: [...tags] };
}

// Notion以外のメモの識別子を誤って外さないよう、先頭の見出しと照合する。
function notionPageTitle(fileName: string, body: string) {
  const id = / [0-9a-f]{32}\.md$/i.exec(fileName);
  if (!id) return;
  const name = fileName.slice(0, id.index).trim();
  if (!name || name === '.' || name === '..') return;
  const [firstLine] = body.split('\n', 1);
  if (firstLine.startsWith('# ') && firstLine.slice(2).trim() === name) return name;
}

export function checkMarkdownSelection(files: readonly File[]) {
  // 選択全体の上限は、最初のファイルを開く前に確かめる。
  if (files.length > 1000 || files.reduce((sum, file) => sum + file.size, 0) > 50_000_000)
    throw new UserError(
      uiText(
        'Markdownファイルは1回に1,000件まで、合計50 MB以内で選んでください。',
        'Select up to 1,000 Markdown files totaling no more than 50 MB.',
      ),
    );
}

export async function parseMarkdownFiles(files: readonly File[]) {
  checkMarkdownSelection(files);
  const notes: MarkdownNote[] = [];
  let skipped = 0;
  let oversized = 0;
  for (const file of files) {
    const fileName = markdownPath(file);
    const suffix = /\.(?:md|markdown)$/i.exec(file.name);
    const title = suffix && file.name.slice(0, suffix.index).trim();
    if (
      !fileName ||
      /[\\/\p{Cc}\p{Bidi_Control}]/u.test(file.name) ||
      !title ||
      title === '.' ||
      title === '..'
    ) {
      skipped++;
      continue;
    }

    // UTF-16の1単位につきUTF-8で最大3バイト。先頭のBOMは文字数に含めない。
    if (title.length > 2048 || file.size > memoLimit * 3 + 3 + emptyTitleHeader.length + 5) {
      oversized++;
      continue;
    }
    let body: string;
    try {
      // 改名したTrueFavの同期記録などを誤って共有対象のメモにしない。
      await checkLocalFileFormat(file);
      const decoder = new TextDecoder('utf-8', { fatal: true });
      body = decoder.decode(await file.arrayBuffer()).replace(/\r\n?/g, '\n');
    } catch {
      // 読み込みエラーに含まれ得る端末のパスは返さない。他のファイルは続ける。
      skipped++;
      continue;
    }

    const untitled = withoutEmptyTitle(body);
    body = untitled ?? body;
    // プロパティ、内部リンク、画像やHTMLの記述も本文の一部として残す。
    if (!body.trim() || /[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(body)) {
      skipped++;
      continue;
    }
    if (body.length > memoLimit) {
      oversized++;
      continue;
    }
    const note: MarkdownNote = { title, body, fileName };
    const pageTitle = untitled === undefined ? notionPageTitle(file.name, body) : '';
    if (pageTitle !== undefined) {
      // 旧版と同じファイルを再度選んだときの重複判定には整形前の名前を使う。
      note.originalTitle = title;
      note.title = pageTitle;
    }
    const modified = new Date(file.lastModified);
    if (modified.getTime() > 0) note.updated = modified.toISOString();
    notes.push(note);
  }
  return { notes, skipped, oversized };
}
