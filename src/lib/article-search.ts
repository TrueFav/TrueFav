import { UserError } from './user-error';
import { uiText } from './i18n';
import { ARTICLE_LIMIT, type ArticleText } from './article';
import { fileLink } from './file-links';
import { isPixivWorkBookmark } from './pixiv';
import { searchText, type SearchCache, fold, searchTerms, type ArticleMatch } from './query';
import type { Bookmark } from './types';

// 一覧では小さな索引だけを持ち、本文は必要になったときに別に読み込む。
export interface ArticleIndex {
  id: string;
  length: number;
  truncated: boolean;
  bytes: number;
  bits: Uint32Array;
}

export type ArticleBody = string | Uint8Array<ArrayBuffer>;

// 1文字と隣り合う2文字を記録すると、日本語を単語に区切らずに候補を絞れる。
// 別の文字が同じ位置に記録されることがあるため、最後は本文で一致を確かめる。
function bitFor(a: number, b: number, words: number): number {
  const hash = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b);
  return (hash ^ (hash >>> 16)) & (words * 32 - 1);
}

function signature(text: string): Uint32Array {
  const value = fold(text);
  const bits = new Uint32Array(2 ** Math.min(10, Math.max(3, Math.ceil(Math.log2(value.length / 8)))));

  for (let i = 0; i < value.length; i++) {
    const a = value.charCodeAt(i);
    const single = bitFor(a, 0, bits.length);
    bits[single >>> 5] |= 1 << (single & 31);

    if (i + 1 < value.length) {
      const pair = bitFor(a, value.charCodeAt(i + 1), bits.length);
      bits[pair >>> 5] |= 1 << (pair & 31);
    }
  }

  return bits;
}

function possible(bits: Uint32Array, term: string) {
  for (let i = 0; i < term.length; i++) {
    const bit = bitFor(term.charCodeAt(i), term.charCodeAt(i + 1) || 0, bits.length);
    if (!(bits[bit >>> 5] & (1 << (bit & 31)))) return false;
  }
  return true;
}

export interface PreparedArticle {
  index: ArticleIndex;
  body: ArticleBody;
  digest: string;
}

export async function articleDigest(text: string, truncated: boolean): Promise<string> {
  const data = new TextEncoder().encode((truncated ? '1' : '0') + text);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
}

export async function prepareArticle(id: string, input: ArticleText): Promise<PreparedArticle> {
  const text = input.text.slice(0, ARTICLE_LIMIT).replace(/[\uD800-\uDBFF]$/, '');
  let body: ArticleBody = text;
  const bits = signature(text);
  const raw = new Blob([text]);

  // 短い本文はそのまま保存する。長い本文も圧縮して小さくなる場合だけ gzip を使う。
  if (raw.size >= 1024 && typeof CompressionStream !== 'undefined') {
    const compressed = raw.stream().pipeThrough(new CompressionStream('gzip'));
    const data = new Uint8Array(await new Response(compressed).arrayBuffer());
    if (data.byteLength < raw.size) body = data;
  }

  const bytes = (typeof body === 'string' ? raw.size : body.byteLength) + bits.byteLength;
  const truncated = input.truncated || input.text.length > text.length;
  return {
    index: { id, length: text.length, truncated, bytes, bits },
    body,
    digest: await articleDigest(text, truncated),
  };
}

export async function unpack(body: ArticleBody) {
  if (typeof body === 'string') return body;

  const stream = new Blob([body]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '';

  // 展開しながら長さを確認し、上限を超えたら最後まで読み込まずに止める。
  for (;;) {
    const chunk = await stream.read();
    if (chunk.done) break;
    text += decoder.decode(chunk.value, { stream: true });

    if (text.length > ARTICLE_LIMIT) {
      await stream.cancel();
      throw new UserError(
        uiText('同期する記事本文が上限を超えています。', 'Article text exceeds the sync limit.'),
      );
    }
  }
  return text + decoder.decode();
}

type Words = ReturnType<typeof searchTerms>;
type Candidate = { id: string; terms: Words };

// カードだけで条件を満たすときと、索引から一致しないと分かるときは本文を開かない。
function termsToCheck(summary: string, bits: Uint32Array, words: Words, includeFiles: boolean) {
  const terms: Words = [];
  for (const word of words) {
    if (summary.includes(word.term)) {
      if (word.negative) return;
      continue;
    }

    if (possible(bits, word.term)) terms.push(word);
    // 旧カードでは記事にない語がファイルの検索情報に含まれる場合がある。最後に一覧で合わせて判定する。
    else if (!word.negative && !includeFiles) return;
  }
  if (terms.length) return terms;
}

function excerpt(text: string, at: number, length: number) {
  const start = Math.max(0, at - 18);
  const end = Math.min(text.length, at + Math.min(length, 80) + 35);
  const part = text.slice(start, end).replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, '');

  // slice の結果が元の文字列を参照すると、短い抜粋を表示する間も5万文字の本文が残る。
  // 抜粋だけを新しい文字列に移し、展開した本文を解放できるようにする。
  const copy = Array.from(part).join('');
  return (start ? '…' : '') + copy + (end < text.length ? '…' : '');
}

function matchBody(text: string, terms: Words): ArticleMatch | undefined {
  const normalized = fold(text);
  const found = terms.filter((word) => normalized.includes(word.term));
  if (!found.length) return;

  // 除外語の一致も一覧側の判定に渡す。除外するカードの抜粋は不要。
  const match: ArticleMatch = { terms: new Set(found.map((word) => word.term)) };
  if (found.some((word) => word.negative)) return match;

  // 「㌔」と「キロ」のように正規化で文字数が変わる場合は、検索した文字列から抜粋する。
  const first = found[0].term;
  const display = normalized.length === text.length ? text : normalized;
  match.excerpt = excerpt(display, normalized.indexOf(first), first.length);
  return match;
}

export async function searchArticles(
  pages: Iterable<Bookmark>,
  indexes: Map<string, ArticleIndex>,
  query: string,
  read: (ids: string[]) => Promise<(ArticleBody | undefined)[]>,
  signal: AbortSignal,
  cache?: SearchCache,
  includeFiles = false,
): Promise<Map<string, ArticleMatch>> {
  const hits = new Map<string, ArticleMatch>();
  const words = searchTerms(query);
  if (!words.length || signal.aborted) return hits;

  // 全候補の一覧を作らず、少量ずつ読み込む。検索が中断したら次の候補も調べない。
  const batch: Candidate[] = [];
  async function checkBatch() {
    const bodies = await read(batch.map((item) => item.id));
    if (signal.aborted) return;

    await Promise.all(
      batch.map(async ({ id, terms }, j) => {
        const body = bodies[j];
        if (!body) return;

        const text = await unpack(body);
        if (signal.aborted) return;
        const match = matchBody(text, terms);
        if (match) hits.set(id, match);
      }),
    );
    batch.length = 0;
  }

  for (const page of pages) {
    if (signal.aborted) break;
    const index = indexes.get(page.id);
    if (!index || page.deletedAt || page.trashedAt || isPixivWorkBookmark(page)) continue;

    const searchFile = includeFiles && words.length > 1 && !!fileLink(page.url);
    const terms = termsToCheck(searchText(page, cache), index.bits, words, searchFile);
    if (!terms) continue;
    batch.push({ id: page.id, terms });
    if (batch.length === 24) {
      await checkBatch();
      if (signal.aborted) return hits;
    }
  }

  if (batch.length && !signal.aborted) await checkBatch();
  return hits;
}
