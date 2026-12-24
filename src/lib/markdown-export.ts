import { hasDeferredImages } from './attachment-summary';
import type { AttachedImage, Attachments } from './attachments';
import { markdownReferences } from './markdown';
import { emptyTitleProperty } from './markdown-import';
import { markdownLinks } from './markdown-links';
import { markdownZip } from './markdown-zip';
import { isNoteUrl } from './note-url';
import type { Favorite } from './types';
import { safeUrl } from './validation';

// Windowsでの展開、隠しフォルダー、Obsidianのリンク記法にも配慮する。
function segment(text: string) {
  const clean = text.normalize('NFC').replace(/[\\/:*?"<>|#^[\]%\p{Cs}\p{Cc}\p{Bidi_Control}]/gu, '_');
  const name =
    [...clean]
      .slice(0, 56)
      .join('')
      .replace(/^[.\s]+|[.\s]+$/g, '') || '_';
  return /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³]) *(?:\.|$)/i.test(name)
    ? '_' + name
    : name;
}

function title(post: Favorite) {
  return post.kind === 'bookmark'
    ? post.title
    : [post.authorOverride || post.author.name, '@' + post.author.handle].join(' ');
}

function notePaths(items: readonly Favorite[]) {
  const paths = new Map<Favorite, string>();
  const used = new Set<string>();
  const numbers = new Map<string, number>();
  for (const post of items) {
    const parts = post.notePath?.replace(/\.(?:md|markdown)$/i, '').split('/') ?? [];
    // 無題のファイル名に本文や内部IDを使わない。同時刻なら通常の重複処理で番号を付ける。
    const name = segment(
      parts.pop() || title(post) || post.savedAt.slice(0, 19).replace('T', ' ').replaceAll(':', '-'),
    );
    let folder = '';
    for (const part of parts) {
      const dir = segment(part).replace(/\.(?:md|webp)$/i, '$&_') + '/';
      if (folder.length + dir.length > 96) break;
      folder += dir;
    }
    const base = folder + name;
    const key = base.toLowerCase();
    let n = numbers.get(key) ?? 1;
    let path;
    do {
      path = base + (n > 1 ? ' ' + n : '') + '.md';
      n++;
    } while (used.has(path.toLowerCase()));
    numbers.set(key, n);
    used.add(path.toLowerCase());
    paths.set(post, path);
  }
  return paths;
}

// 元のプロパティ欄を二重に作らない。既存の項目を上書きせず、TrueFavの値も残す。
function properties(post: Favorite, memo: string) {
  const existing = /^---[ \t]*\r?\n([\s\S]*?)^(?:---|\.\.\.)[ \t]*\r?$/m.exec(memo);
  const header = existing?.index === 0 ? existing[1] : '';
  const fields: string[] = [];
  function include(key: string, value: string | string[]) {
    if (!value.length) return;
    const json = JSON.stringify(value).replace(
      /[\u0085\u2028\u2029]/g,
      (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
    );
    const current = new RegExp('^' + key + '[ \\t]*:(.*)$', 'im').exec(header);
    if (current) {
      if (current[1].trim() === json) return;
      key = 'truefav-' + key;
      if (new RegExp('^' + key + '[ \\t]*:', 'im').test(header)) return;
    }
    fields.push(key + ': ' + json);
  }
  if (isNoteUrl(post.url) && !title(post) && !/^truefav-title[ \t]*:/im.test(header))
    fields.push(emptyTitleProperty);
  else include('title', title(post));
  const source = safeUrl(post.url);
  if (source && !/(?:^|\.)truefav\.invalid\.?$/i.test(new URL(source).hostname)) include('source', source);
  include('tags', post.tags);
  if (post.noteAliases) include('aliases', post.noteAliases);
  if (!fields.length) return memo;
  const start = '---\n' + fields.join('\n') + '\n';
  return start + (existing?.index === 0 ? memo.slice(memo.indexOf('\n') + 1) : '---\n\n' + memo);
}

function relative(from: string, to: string) {
  const folder = from.split('/').slice(0, -1);
  const path = to.split('/');
  while (folder.length && folder[0] === path[0]) {
    folder.shift();
    path.shift();
  }
  return (
    '../'.repeat(folder.length) +
    path.map((s) => encodeURIComponent(s).replace(/\(/g, '%28').replace(/\)/g, '%29')).join('/')
  );
}

// コード例や同名の文字列は置き換えない。実際のリンク先だけを元の本文の位置で差し替える。
function noteBody(
  post: Favorite,
  paths: Map<Favorite, string>,
  resolve: ReturnType<typeof markdownLinks<Favorite>>,
  images: AttachedImage[],
  assets: string[],
) {
  const from = paths.get(post)!;
  const used = new Set<number>();
  const memo = post.memo!;
  const parts: string[] = [];
  let offset = 0;
  for (const ref of markdownReferences(memo)) {
    const { target, kind, start, end } = ref;
    let value;
    if (ref.image) {
      const index = images.findIndex((image) => image.source === target);
      if (index === -1) continue;
      used.add(index);
      value = kind === 'wiki' ? assets[index] : relative(from, assets[index]);
    } else {
      const { note, label, saved } = resolve.details(post, target, kind);
      if (!note) {
        // ZIPにはIDが残らない。参照先のない記録を同名の別ファイルへつながない。
        if (saved) {
          const opener = memo.lastIndexOf('[', start - 1) - (kind === 'wiki' ? 1 : 0);
          if (opener >= offset) {
            parts.push(memo.slice(offset, opener), '\\');
            offset = opener;
          }
        }
        continue;
      }
      const path = paths.get(note)!;
      const anchor = target.indexOf('#');
      value = kind === 'wiki' ? path.slice(0, -3) : relative(from, path);
      if (anchor >= 0) value += target.slice(anchor);
      // 実ファイル名と表示が異なる場合だけ別名を補う。明示済みのラベルは原文のまま。
      if (kind === 'wiki' && /^[ \t]*\]\]/.test(memo.slice(end))) {
        const alias = note.noteAliases?.includes(target.split('#', 1)[0].trim());
        const display = label ?? (saved || alias ? target : undefined);
        if (display && display !== value) {
          value += '|' + display.replace(/[\\[\]|<>\p{Cc}\p{Bidi_Control}]/gu, '_');
        }
      }
    }
    parts.push(memo.slice(offset, start), value);
    offset = end;
  }
  parts.push(memo.slice(offset));
  for (const [index, asset] of assets.entries()) {
    if (!used.has(index)) parts.push('\n\n![](' + relative(from, asset) + ')');
  }
  return properties(post, parts.join(''));
}

export async function exportMarkdown(
  rows: readonly Favorite[],
  load: (post: Favorite) => Promise<Attachments>,
  progress?: (count: number) => void,
) {
  const items = rows.filter((post) => !post.deletedAt && !post.trashedAt && post.memo?.trim());
  if (!items.length) return;
  const paths = notePaths(items);
  const resolve = markdownLinks(items);
  const zip = markdownZip();
  let count = 0;
  for (const post of items) {
    const attachments = hasDeferredImages(post) ? await load(post) : post.attachments;
    const images = attachments?.images ?? [];
    const assets = images.map(({ data }, index) => {
      const path = 'attachments/' + (count + 1) + '-' + (index + 1) + '.webp';
      const decoded = atob(data);
      const bytes = new Uint8Array(decoded.length);
      for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
      zip.add(path, bytes, post.updatedAt);
      return path;
    });
    zip.add(paths.get(post)!, noteBody(post, paths, resolve, images, assets), post.updatedAt);
    count++;
    if (count % 32 === 0) {
      progress?.(count);
      await new Promise((done) => setTimeout(done, 0));
    }
  }
  return { file: zip.finish(), count };
}
