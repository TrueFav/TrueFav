import { ARTICLE_LIMIT } from './article';
import { articleDigest, unpack } from './article-search';
import { bookmarkId } from './bookmark';
import {
  excerpt,
  maxBytes,
  projectRemote,
  remoteExcerpt,
  verifyRemoteItems,
  verifyRemoteScope,
  type RemoteItem,
  type RemoteScope,
} from './mcp-remote-index';
import { matchesRemoteCard, splitExcerpt, sharedMemoLimit, type SplitOptions } from './mcp-scope';
import { allowsRemoteOperation } from './mcp-remote-permissions';
import { isSocialBookmark } from './post-details';
import { readBackupBatch, supportsArticle } from './repository';

export { splitExcerpt, type SplitOptions };
export type SplitDetail = { id: string; text?: string; memo?: string; article?: string; completeMemo?: true };
type Item = RemoteItem & { part?: number };
export type SplitIndex = {
  version: 2;
  scope: RemoteScope;
  items: Item[];
  details: SplitOptions;
  parts: string[];
};

export const maxParts = 8;
export const targetPartBytes = 128 * 1024;
export const maxCompactItems = 32_768;
const encoder = new TextEncoder();
const bytes = (text: string) => encoder.encode(text).byteLength;
const fields = ['text', 'memo'] as const;

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid TrueFav split index or detail');
}

function only(value: object, allowed: string[]) {
  check(value && typeof value === 'object' && !Array.isArray(value));
  check(Object.keys(value).every((key) => allowed.includes(key)));
}

export function verifyOptions(scope: RemoteScope, details: SplitOptions) {
  verifyRemoteScope(scope);
  only(details, ['fullMemos', 'articles']);
  check(typeof details.fullMemos === 'boolean' && typeof details.articles === 'boolean');
  check(!details.fullMemos || scope.memos);
}

function fits(size: number, limit = maxBytes) {
  if (size > limit) throw new RangeError('TrueFav split sharing exceeds the size limit');
}

// UTF-16の1単位はUTF-8で最大3バイト。明らかに小さなデータをサイズ確認のためだけに再符号化しない。
export function checkSharingSize(text: string) {
  check(typeof text === 'string');
  fits(text.length);
  if (text.length * 3 > maxBytes) fits(bytes(text));
}

export async function splitDigest(text: string) {
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// 同じメモへの別の変更で照合値を使い回さず、置換前の本文もクラウドに複製しない。
export function memoBaseDigest(requestId: string, memo: string) {
  return splitDigest(JSON.stringify([requestId, memo]));
}

// rows は軽量形式を明示的に選択した場合だけ使う。各欄の名前と、保存日時と同じ更新日時を
// 繰り返さない。検索語やIDを縮めたり、URLからサイト名を毎回再計算したりしない。
function compactRow(item: Item) {
  check(item.phixivAllowed === undefined || item.phixivAllowed === true);
  return [
    item.id,
    item.kind,
    item.title,
    item.author,
    item.tags,
    item.savedAt,
    item.updatedAt === item.savedAt ? null : item.updatedAt,
    item.url ?? null,
    item.site ?? null,
    item.fileName ?? null,
    item.text,
    item.memo ?? null,
    (item.textTruncated ? 1 : 0) | (item.memoTruncated ? 2 : 0) | (item.phixivAllowed ? 4 : 0),
    item.part ?? null,
    ...(item.phixivImagePath !== undefined ? [item.phixivImagePath] : []),
  ];
}

// 既存の14欄はそのまま。許可した作品の画像パスがある場合だけ15欄目を追加する。
// 共有許可、タグ、ID、URL、文字数は通常形式と同じ検査に通す。
// 空文字と、共有対象外で値が存在しない欄（null）は区別する。
function expandRow(row: unknown): Item {
  check(Array.isArray(row) && (row.length === 14 || (row.length === 15 && typeof row[14] === 'string')));
  const [id, kind, title, author, tags, savedAt, updated, url, site, fileName, text, memo, flags, part] = row;
  check(Number.isInteger(flags) && flags >= 0 && flags <= 7);
  const item: Item = {
    id,
    kind,
    title,
    author,
    tags,
    savedAt,
    updatedAt: updated === null ? savedAt : updated,
    text,
  };
  if (url !== null) item.url = url;
  if (site !== null) item.site = site;
  if (fileName !== null) item.fileName = fileName;
  if (memo !== null) item.memo = memo;
  if (flags & 1) item.textTruncated = true;
  if (flags & 2) item.memoTruncated = true;
  if (flags & 4) item.phixivAllowed = true;
  if (part !== null) item.part = part;
  if (row.length === 15) item.phixivImagePath = row[14];
  return item;
}

export function encodeSplitIndex(index: SplitIndex, compact = false) {
  if (!compact) return JSON.stringify(index);
  const { version, scope, items, details, parts } = index;
  return JSON.stringify({ version, scope, rows: items.map(compactRow), details, parts });
}

// 既に完全検査済みでダイジェストの一致を確かめた索引の再読専用。
export function openVerifiedSplitIndex(input: string | object): SplitIndex {
  const index = (typeof input === 'string' ? JSON.parse(input) : input) as SplitIndex & { rows?: unknown[] };
  check(index && index.version === 2);
  const compact = Object.hasOwn(index, 'rows');
  only(index, ['version', 'scope', compact ? 'rows' : 'items', 'details', 'parts']);
  verifyOptions(index.scope, index.details);
  const { parts } = index;
  check(Array.isArray(parts) && parts.length <= maxParts && new Set(parts).size === parts.length);
  check(parts.every((hash) => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash)));
  if (compact) {
    const { version, scope, rows, details } = index;
    check(Array.isArray(rows));
    // 小さな行を大量に詰めたときの展開時のメモリも制限する。
    fits(rows.length, maxCompactItems);
    return { version, scope, items: rows.map(expandRow), details, parts };
  }
  check(Array.isArray(index.items));
  return index;
}

function canHaveArticle(row: Item, details: SplitOptions) {
  return details.articles && row.kind === 'bookmark' && !!row.url && !isSocialBookmark({ url: row.url });
}

export function parseSplitIndex(text: string): SplitIndex {
  checkSharingSize(text);
  const index = openVerifiedSplitIndex(text);
  verifyRemoteItems(index.items, index.scope, true);
  let last = -1;
  // 旧版は新しい順、軽量版は追加時に既存の番号を保てるよう古い順に採番する。
  const reverse = index.items.find((item) => item.part !== undefined)?.part === index.parts.length - 1;
  for (const row of index.items) {
    for (const key of fields) {
      const value = row[key] ?? '';
      check(value.length <= splitExcerpt && !/[\uD800-\uDBFF]$/.test(value));
      // サロゲートペアをまたぐ場合だけ抜粋は1文字短くなる。
      if (row[`${key}Truncated`]) check(row.part !== undefined && value.length >= splitExcerpt - 1);
    }
    if (row.part === undefined) continue;
    check(Number.isInteger(row.part) && row.part >= 0 && row.part < index.parts.length);
    const position = reverse ? index.parts.length - 1 - row.part : row.part;
    check(position === last || position === last + 1);
    check(row.textTruncated || row.memoTruncated || canHaveArticle(row, index.details));
    last = position;
  }
  check(last + 1 === index.parts.length);
  return index;
}

// 本文のSHA-256と index.parts[part] の照合は非同期の読み出し側で行う。
// 各カードの詳細は必ず1つのファイル内に収め、索引と同じ順序・同じIDで照合する。
export function parseSplitPart(text: string, index: SplitIndex, part: number): SplitDetail[] {
  checkSharingSize(text);
  check(Number.isInteger(part) && part >= 0 && part < index.parts.length);
  const rows: SplitDetail[] = JSON.parse(text);
  const expected = index.items.filter((row) => row.part === part);
  check(Array.isArray(rows) && rows.length > 0 && rows.length === expected.length);
  for (const [i, detail] of rows.entries()) {
    only(detail, ['id', 'text', 'memo', 'article', 'completeMemo']);
    const row = expected[i];
    check(detail.id === row.id && Object.keys(detail).length > 1);
    for (const key of fields) {
      const body = detail[key];
      if (!row[`${key}Truncated`]) {
        check(body === undefined);
        continue;
      }
      const limit = key === 'memo' && index.details.fullMemos ? sharedMemoLimit : excerpt;
      check(typeof body === 'string' && body.length > splitExcerpt && body.length <= limit);
      check(remoteExcerpt(body, splitExcerpt) === row[key]);
    }
    if (detail.completeMemo !== undefined) {
      check(detail.completeMemo === true && row.memoTruncated && index.scope.memos);
      check(allowsRemoteOperation(index.scope.allowed, 'check'));
    }
    if (detail.article !== undefined) {
      check(canHaveArticle(row, index.details));
      check(
        typeof detail.article === 'string' &&
          detail.article.length > 0 &&
          detail.article.length <= ARTICLE_LIMIT,
      );
    }
  }
  return rows;
}

type Entry = Awaited<ReturnType<typeof readBackupBatch>>['entries'][number];

// 本文を取りに行く通信はしない。端末にある版・検索索引・本文が一致したときだけ採用する。
export async function savedArticle(entry: Entry) {
  const { post } = entry;
  if (!('version' in entry) || !supportsArticle(post)) return;
  const { version, index, body } = entry;
  if (version) {
    check(version.id === post.id && typeof version.updatedAt === 'string');
    check(
      Number.isFinite(Date.parse(version.updatedAt)) &&
        new Date(version.updatedAt).toISOString() === version.updatedAt,
    );
  }
  if (!version || version.digest === null) {
    check(index === undefined && body === undefined);
    return;
  }
  check(index?.id === post.id && typeof index.truncated === 'boolean');
  check(typeof body === 'string' || body instanceof Uint8Array);
  check((await bookmarkId(post.url)) === post.id);
  const text = await unpack(body);
  check(text.length > 0 && text.length === index.length && text.length <= ARTICLE_LIMIT);
  check((await articleDigest(text, index.truncated)) === version.digest);
  return text;
}

// プレビューと実際の分割保存で、検索できる範囲と詳細でのみ読める範囲を一致させる。
export async function projectSplitEntry(
  entry: Entry,
  scope: RemoteScope & { artworkGrants?: string[] },
  details: SplitOptions,
  longChecklist = false,
) {
  const item = projectRemote(entry.post, scope);
  check(item);
  const detail: SplitDetail = { id: item.id };
  for (const key of fields) {
    const value = item[key];
    if (!value || value.length <= splitExcerpt) continue;
    detail[key] = key === 'memo' && details.fullMemos ? entry.post.memo : value;
    item[key] = remoteExcerpt(value, splitExcerpt);
    item[`${key}Truncated`] = true;
  }
  // 2,000文字ぴったりのメモと、それ以上の本文を切った抜粋は長さから区別できない。
  // 送る本文を増やさず、対応端末で元の本文に一致した詳細だけを明示する。
  if (
    longChecklist &&
    detail.memo &&
    detail.memo === entry.post.memo &&
    allowsRemoteOperation(scope.allowed, 'check')
  )
    detail.completeMemo = true;
  if (canHaveArticle(item, details)) {
    const article = await savedArticle(entry);
    if (article) detail.article = article;
  }
  return { item, detail };
}

export type Pending = { item: Item; indexSize: number; detail?: { text: string; size: number } };

// 順序を変えずに先頭から詰めると、指定した容量での最少ファイル数が分かる。
// 大きな1件は単独で許す。ほかのファイルの目安までその1件に合わせない。
function partStarts(rows: Pending[], limit: number) {
  const starts: number[] = [];
  let size = 0;
  for (let i = 0; i < rows.length; i++) {
    const { detail } = rows[i];
    if (!detail) continue;
    // 開き括弧を最初に数え、各カードの末尾にカンマまたは閉じ括弧を1バイト足す。
    if (!size || size + detail.size + 1 > limit) {
      starts.push(i);
      if (starts.length > maxParts) break;
      size = 1;
    }
    size += detail.size + 1;
  }
  return starts;
}

// 端末内の前回の区切りはヒントに限る。現在の共有対象だけで再構築し、
// 区切りの消失やサイズの偏りが大きい場合は通常の分割に戻す。
function previousStarts(rows: Pending[], boundaries: string[], limit: number) {
  if (!boundaries.length || boundaries.length >= maxParts) return;
  const starts = [0];
  let size = 1;
  for (const [i, row] of rows.entries()) {
    if (row.item.id === boundaries[starts.length - 1]) {
      if (i === 0) return;
      starts.push(i);
      size = 1;
    }
    size += row.detail!.size + 1;
    if (size > limit && starts.at(-1) !== i) return;
  }
  if (starts.length === boundaries.length + 1) return starts;
}

function pack(pending: Pending[], compact: boolean, previous?: string[]) {
  const rows = pending.filter((row) => row.detail);
  if (compact) rows.reverse();
  // 128 KiBで8ファイルを超えるときだけ、収まる最小の容量を二分探索する。
  // 繰り返すのは計算済みのバイト数の加算だけ。文字列の結合とハッシュは最後に行う。
  let starts = partStarts(rows, targetPartBytes);
  let limit = targetPartBytes;
  if (starts.length > maxParts) {
    let low = targetPartBytes + 1;
    let high = maxBytes;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (partStarts(rows, mid).length > maxParts) low = mid + 1;
      else high = mid;
    }
    starts = partStarts(rows, low);
    limit = low;
    fits(starts.length, maxParts);
  }
  if (compact && previous && starts.length === previous.length + 1) {
    const ceiling = Math.min(maxBytes, starts.length === maxParts ? Math.floor(limit * 1.25) : limit);
    starts = previousStarts(rows, previous, ceiling) ?? starts;
  }
  const parts = starts.map((start, part) => {
    const end = starts[part + 1] ?? rows.length;
    const lines: string[] = [];
    for (let i = start; i < end; i++) {
      const { item, detail } = rows[i];
      if (!detail) continue;
      item.part = part;
      lines.push(detail.text);
    }
    if (compact) lines.reverse();
    return '[' + lines.join(',') + ']';
  });
  return { parts, boundaries: starts.slice(1).map((i) => rows[i].item.id) };
}

export async function collectSplitRows(
  scope: RemoteScope,
  details: SplitOptions,
  signal?: AbortSignal,
  compact = false,
  artworkGrants?: string[],
  longChecklist = false,
) {
  verifyOptions(scope, details);
  // 読み取り中の設定変更で、最初に選んだ共有範囲が広がらないようにする。
  scope = { ...scope, allowed: [...scope.allowed] };
  const selection = { ...scope, artworkGrants };
  details = { ...details };
  const rows: Pending[] = [];
  let total = 0;
  let indexBytes = 0;
  let detailBytes = 0;
  let after: string | undefined;
  do {
    signal?.throwIfAborted();
    // カードと本文は同じ取引で読み、範囲外の本文には触れない。
    const batch = await readBackupBatch(after, {
      articles: details.articles,
      project(post) {
        total++;
        if (matchesRemoteCard(post, scope)) return post;
      },
    });
    after = batch.after;
    for (const entry of batch.entries) {
      signal?.throwIfAborted();
      const { item, detail } = await projectSplitEntry(entry, selection, details, longChecklist);
      // 全件を読み切る前にも上限を確認。最終的なサイズは分割後の内容で改めて検証する。
      const hasDetail = Object.keys(detail).length > 1;
      let indexSize: number;
      if (compact) {
        fits(rows.length + 1, maxCompactItems);
        // 分割先の0〜7はすべて1バイト。未確定の番号をnullの4バイトで過大計上しない。
        indexSize = bytes(JSON.stringify(compactRow(hasDetail ? { ...item, part: 0 } : item)));
      } else indexSize = bytes(JSON.stringify(item));
      indexBytes += indexSize;
      fits(indexBytes);
      const row: Pending = { item, indexSize };
      if (hasDetail) {
        const text = JSON.stringify(detail);
        const size = bytes(text);
        fits(size + 2);
        detailBytes += size;
        fits(detailBytes, maxBytes * maxParts);
        row.detail = { text, size };
      }
      rows.push(row);
    }
  } while (after);
  rows.sort(({ item: a }, { item: b }) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : 0));
  return { rows, total, scope, details, indexBytes };
}

export async function prepareSplitIndex(
  scope: RemoteScope,
  details: SplitOptions,
  signal?: AbortSignal,
  compact = false,
  previous?: string[],
  artworkGrants?: string[],
  longChecklist = false,
) {
  const input = await collectSplitRows(scope, details, signal, compact, artworkGrants, longChecklist);
  return encodeSplitRows(input, compact, signal, previous);
}

export async function encodeSplitRows(
  { rows, total, scope, details }: Awaited<ReturnType<typeof collectSplitRows>>,
  compact: boolean,
  signal?: AbortSignal,
  previous?: string[],
) {
  const { parts, boundaries } = pack(rows, compact, previous);
  const hashes: string[] = [];
  for (const part of parts) {
    signal?.throwIfAborted();
    hashes.push(await splitDigest(part));
  }
  const text = encodeSplitIndex(
    {
      version: 2,
      scope,
      items: rows.map((row) => row.item),
      details,
      parts: hashes,
    },
    compact,
  );
  const index = parseSplitIndex(text);
  parts.forEach((part, i) => parseSplitPart(part, index, i));
  return { text, parts, hashes, boundaries, count: rows.length, total };
}
