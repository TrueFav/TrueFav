import { domainTag, isSiteTag } from './domain-tags';
import { describeFile } from './file-card';
import { fileLink, isFileService } from './file-links';
import { remotePermissions, type RemotePermission } from './mcp-remote-permissions';
import { excerpt, matchesRemoteCard, requiresFilePermission, sharedCard } from './mcp-scope';
import { isNoteUrl } from './note-url';
import { pixivArtworkId } from './pixiv-url';
import { artworkGranted, phixivImagePath, validPhixivImagePath } from './phixiv';
import { recordedAuthor, postText } from './post-details';
import { listLibraryPosts } from './repository';
import type { Favorite } from './types';
import { safeUrl } from './validation';

export type ShareSource = 'web' | 'chrome' | 'android' | 'ios';
export type RemoteScope = {
  tag: string;
  source?: ShareSource;
  all?: true;
  memos: boolean;
  files: boolean;
  phixiv?: true;
  phixivImages?: true;
  allowed: RemotePermission[];
};
export type RemoteItem = {
  id: string;
  kind: 'post' | 'bookmark' | 'file' | 'note';
  title: string;
  author: string;
  tags: string[];
  savedAt: string;
  updatedAt: string;
  url?: string;
  phixivAllowed?: true;
  phixivImagePath?: string;
  site?: string;
  fileName?: string;
  text: string;
  textTruncated?: true;
  memo?: string;
  memoTruncated?: true;
};
export type RemoteIndex = { version: 1; scope: RemoteScope; items: RemoteItem[] };

export const maxBytes = 4 * 1024 * 1024;
export { excerpt };

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid TrueFav sharing index');
}

function only(value: object, keys: string[]) {
  check(value && typeof value === 'object' && !Array.isArray(value));
  check(Object.keys(value).every((key) => keys.includes(key)));
}

function string(value: unknown, max: number) {
  return typeof value === 'string' && value.length <= max;
}

function tag(value: string) {
  return string(value, 80) && !!value && value === value.trim().normalize('NFC');
}

export function verifyRemoteScope(scope: RemoteScope) {
  only(scope, ['tag', 'source', 'all', 'memos', 'files', 'phixiv', 'phixivImages', 'allowed']);
  check(scope.source === undefined || ['web', 'chrome', 'android', 'ios'].includes(scope.source));
  check(scope.all === true ? scope.tag === '' : scope.all === undefined && tag(scope.tag));
  check(typeof scope.memos === 'boolean' && typeof scope.files === 'boolean');
  check(scope.phixiv === undefined || scope.phixiv === true);
  check(scope.phixivImages === undefined || (scope.phixiv === true && scope.phixivImages === true));
  check(Array.isArray(scope.allowed) && scope.allowed.length <= remotePermissions.length);
  check(scope.allowed.every((op) => remotePermissions.includes(op)));
  check(new Set(scope.allowed).size === scope.allowed.length);
  const checkOnly = scope.allowed.includes('check');
  const replace = scope.allowed.includes('replace');
  check(!(checkOnly && replace));
  check(scope.memos || (!checkOnly && !replace));
}

export function remoteExcerpt(text: string, limit = excerpt) {
  return text.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '');
}

// 保存時に表示項目を確定する。同期データや画像をそのまま渡さず、検索に使う欄だけを取り出す。
export function projectRemote(
  post: Favorite,
  scope: RemoteScope & { artworkGrants?: string[] },
): RemoteItem | undefined {
  if (!matchesRemoteCard(post, scope)) return;
  const card = sharedCard(post, { ...scope, images: false });
  if (!card) return;
  const file = card.kind === 'bookmark' ? describeFile(card) : undefined;
  const note = isNoteUrl(card.url);
  const site = domainTag(card.url);
  const author = recordedAuthor(card);
  const text = postText(card);
  const allowed = artworkGranted(post, scope);
  const imagePath = allowed && scope.phixivImages === true && phixivImagePath(post);
  return {
    id: card.id,
    kind: note ? 'note' : requiresFilePermission(card) ? 'file' : card.kind,
    title: card.kind === 'post' ? author + ' の投稿' : (file?.title ?? card.title),
    author,
    tags: card.tags.filter((value) => !isSiteTag(value, site)),
    savedAt: card.savedAt,
    updatedAt: card.updatedAt,
    ...(!note && !file?.local && { url: card.url, site }),
    ...(allowed && { phixivAllowed: true as const }),
    ...(imagePath && { phixivImagePath: imagePath }),
    ...(file?.name && { fileName: file.name }),
    text: remoteExcerpt(text),
    ...(text.length > excerpt && { textTruncated: true }),
    ...(card.memo && {
      memo: remoteExcerpt(card.memo),
      ...(card.memo.length > excerpt && { memoTruncated: true }),
    }),
  };
}

// プレビューも送信と同じ投影を通す。全体を再構築せず、上限を超えたところで止める。
export async function previewRemoteBytes(
  posts: readonly Favorite[],
  scope: RemoteScope,
  signal: AbortSignal,
) {
  const encoder = new TextEncoder();
  const size = (value: unknown) => encoder.encode(JSON.stringify(value)).byteLength;
  let bytes = size({ version: 1, scope, items: [] });
  let separator = 0;
  let nextYield = performance.now() + 12;
  for (const post of posts) {
    if (performance.now() >= nextYield) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (signal.aborted) return;
      nextYield = performance.now() + 12;
    }
    const item = projectRemote(post, scope);
    if (item) {
      bytes += separator + size(item);
      if (bytes > maxBytes) return bytes;
      separator = 1;
    }
  }
  return bytes;
}

// 同じ内容なら同じバイト列を生成する。カード以外の保存や別タグの更新で再送しない。
export async function buildRemoteIndex(scope: RemoteScope): Promise<string> {
  return (await prepareRemoteIndex(scope)).text;
}

export async function prepareRemoteIndex(scope: RemoteScope, artworkGrants?: string[]) {
  verifyRemoteScope(scope);
  const items: RemoteItem[] = [];
  const posts = await listLibraryPosts();
  const selection = { ...scope, artworkGrants };
  for (const post of posts) {
    const item = projectRemote(post, selection);
    if (item) items.push(item);
  }
  items.sort((a, b) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : 0));
  const text = JSON.stringify({ version: 1, scope, items });
  parseRemoteIndex(text);
  return { text, count: items.length, total: posts.length };
}

const itemFields = [
  'id',
  'kind',
  'title',
  'author',
  'tags',
  'savedAt',
  'updatedAt',
  'url',
  'phixivAllowed',
  'phixivImagePath',
  'site',
  'fileName',
  'text',
  'textTruncated',
  'memo',
  'memoTruncated',
];

function stamp(value: string) {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

// 公開時の完全検査に合格し、保存済みのダイジェストとも一致した本文専用。
// 検索のたびに全カードのURLと日時を再検査せず、版と操作権限は毎回確認する。
export function openVerifiedIndex(input: string | object): RemoteIndex {
  const index: RemoteIndex = typeof input === 'string' ? JSON.parse(input) : input;
  only(index, ['version', 'scope', 'items']);
  const { scope, items } = index;
  check(index.version === 1 && Array.isArray(items));
  verifyRemoteScope(scope);
  return index;
}

// 共有元の設定と内容が一致しないファイルや通常のバックアップを検索対象にしない。
export function parseRemoteIndex(text: string): RemoteIndex {
  if (typeof text !== 'string' || text.length > maxBytes || new TextEncoder().encode(text).length > maxBytes)
    throw new RangeError('TrueFav sharing index exceeds 4 MiB');
  const index = openVerifiedIndex(text);
  verifyRemoteItems(index.items, index.scope);
  return index;
}

// 分割索引でも、元の共有範囲・URL・タグ・重複IDの検査をすべて適用する。
export function verifyRemoteItems(items: RemoteItem[], scope: RemoteScope, split = false) {
  const fields = split ? [...itemFields, 'part'] : itemFields;
  const ids = new Set<string>();
  for (const row of items) {
    only(row, fields);
    check(['post', 'bookmark', 'file', 'note'].includes(row.kind));
    check(string(row.id, 68) && (row.kind === 'post' ? /^\d{1,30}$/ : /^web-[a-f0-9]{64}$/).test(row.id));
    check(!ids.has(row.id));
    ids.add(row.id);
    check(string(row.title, 2048) && string(row.author, 2048));
    check(stamp(row.savedAt) && (row.updatedAt === row.savedAt || stamp(row.updatedAt)));
    check(string(row.text, excerpt) && (row.textTruncated === undefined || row.textTruncated === true));
    check(row.memo === undefined || (scope.memos && string(row.memo, excerpt)));
    check(row.memoTruncated === undefined || (row.memoTruncated === true && !!row.memo));
    check(row.fileName === undefined || (row.kind === 'file' && string(row.fileName, 2048)));
    if (row.kind === 'file') check(scope.files);
    if (row.kind === 'note') check(scope.memos && !!row.memo && row.url === undefined);
    if (row.phixivAllowed !== undefined)
      check(
        row.phixivAllowed === true &&
          scope.phixiv &&
          row.kind === 'bookmark' &&
          typeof row.url === 'string' &&
          !!pixivArtworkId(row.url),
      );
    if (row.phixivImagePath !== undefined)
      check(
        scope.phixivImages && row.kind === 'bookmark' && validPhixivImagePath(row.url, row.phixivImagePath),
      );
    if (row.url !== undefined) {
      check(!!safeUrl(row.url) && !/(?:^|\.)truefav\.invalid\.?$/.test(new URL(row.url).hostname));
      check(row.site === domainTag(row.url));
      check((row.kind === 'file') === (isFileService(row.url) || !!fileLink(row.url)));
    } else {
      check((row.kind === 'file' || row.kind === 'note') && row.site === undefined);
    }
    check(Array.isArray(row.tags) && row.tags.length <= 32 && row.tags.every(tag));
    if (!scope.all) check(row.tags.includes(scope.tag) && !isSiteTag(scope.tag, row.site ?? ''));
    check(new Set(row.tags).size === row.tags.length);
  }
}
