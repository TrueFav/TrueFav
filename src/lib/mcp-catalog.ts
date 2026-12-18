import { siteName } from './domain-tags';
import { maxBytes, type RemoteItem, type RemoteScope } from './mcp-remote-index';
import {
  checkSharingSize,
  encodeSplitIndex,
  maxCompactItems,
  maxParts,
  parseSplitIndex,
  splitDigest,
  verifyOptions,
  type SplitIndex,
  type SplitOptions,
} from './mcp-split';
import { fold, searchTerms } from './query';

type Counts = [string, number][];
export type PageInfo = {
  hash: string;
  bytes: number;
  detail?: string;
  binding?: string;
  count: number;
  newest: string;
  oldest: string;
  tags: Counts;
  sites: Counts;
  kinds: RemoteItem['kind'][];
  ids: string[];
  filter: string;
};
export type Catalog = {
  version: 3;
  scope: RemoteScope;
  details: SplitOptions;
  pages: PageInfo[];
};

const minFilterBytes = 64;
const maxFilterBytes = 8192;
const encoder = new TextEncoder();
const digest = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid TrueFav search catalog');
}

function only(value: object, fields: string[]) {
  check(value && typeof value === 'object' && !Array.isArray(value));
  check(Object.keys(value).every((key) => fields.includes(key)));
}

// 検索時と候補の絞り込み時で、対象の欄・連結順・正規化を揃える。
export function searchHaystack(card: RemoteItem) {
  return fold(
    [card.title, card.author, card.url, card.fileName, ...card.tags, card.text, card.memo].join('\n'),
  );
}

// IDの振り分け専用。衝突した索引は公開せず、取得時にも必ずカードの元のIDで照合する。
function route(id: string) {
  let a = 0x811c9dc5;
  let b = a;
  for (let i = 0; i < id.length; i++) {
    a = Math.imul(a ^ id.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ id.charCodeAt(id.length - 1 - i), 0x01000193);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

export function pageHasId(page: PageInfo, id: string) {
  return page.ids.includes(route(id));
}

// 部分一致に必要な1文字と連続2文字を、String.includes と同じUTF-16単位で登録する。
// 各組を混ぜた32ビットから、Bloomフィルターの位置を2つ取る。
function mix(n: number) {
  n = Math.imul(n ^ (n >>> 16), 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
  return n ^ (n >>> 16);
}

function makeFilter(items: RemoteItem[]) {
  const bits = new Uint8Array(maxFilterBytes);
  let used = 0;
  function set(position: number) {
    const byte = position >>> 3;
    const flag = 1 << (position & 7);
    if (!(bits[byte] & flag)) used++;
    bits[byte] |= flag;
  }
  function add(value: number) {
    const hash = mix(value);
    set(hash & 0xffff);
    set(hash >>> 16);
  }
  function scan(text: string) {
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      add(code);
      if (i) add((text.charCodeAt(i - 1) << 16) | code);
    }
  }
  for (const row of items) {
    scan(searchHaystack(row));
    if (row.author) scan(fold(row.author));
  }
  // 短文や繰り返しが多いときは、上半分を下半分に重ねて転送量を減らす。
  let size = bits.length;
  while (size > minFilterBytes && used <= size) {
    size /= 2;
    for (let i = 0; i < size; i++) bits[i] |= bits[i + size];
  }
  return btoa(String.fromCharCode(...bits.subarray(0, size)));
}

type FilterArgs = { query?: string; author?: string; site?: string; tag?: string; kind?: string };

// 可能性のあるページは実際の検索で確認する。除外語だけではページを棄却できない。
export function pageMayMatch(page: PageInfo, args: FilterArgs) {
  if (args.kind && !page.kinds.some((kind) => kind === args.kind)) return false;
  if (args.tag && !page.tags.some(([name]) => name === args.tag)) return false;
  if (args.site) {
    const site = siteName(args.site);
    if (!site || !page.sites.some(([name]) => name === site)) return false;
  }
  const terms = searchTerms(args.query)
    .filter((word) => !word.negative)
    .map((word) => word.term);
  if (args.author) terms.push(fold(args.author));
  if (!terms.length) return true;

  const bits = atob(page.filter);
  const has = (position: number) =>
    (bits.charCodeAt((position >>> 3) & (bits.length - 1)) & (1 << (position & 7))) !== 0;
  for (const word of terms) {
    for (let i = 0; i < word.length; i++) {
      const code = word.charCodeAt(i);
      const hash = mix(i ? (word.charCodeAt(i - 1) << 16) | code : code);
      if (!has(hash & 0xffff) || !has(hash >>> 16)) return false;
    }
  }
  return true;
}

// 詳細が同じでも、許可項目、ID、順序、抜粋や記事の対象が変わったときは再検証する。
function binding(index: SplitIndex) {
  const rows = index.items
    .filter((item) => item.part === 0)
    .map((row) => [
      row.id,
      row.kind,
      row.url,
      row.textTruncated ? row.text : null,
      row.memoTruncated ? row.memo : null,
    ]);
  return splitDigest(JSON.stringify([1, 0, index.parts[0], index.scope, index.details, rows]));
}

export async function describePage(index: SplitIndex, text: string): Promise<PageInfo> {
  const { items, parts } = index;
  check(items.length && parts.length <= 1);
  const tags = new Map<string, number>();
  const sites = new Map<string, number>();
  const kinds = new Set<RemoteItem['kind']>();
  for (const [i, item] of items.entries()) {
    check(!i || items[i - 1].savedAt >= item.savedAt);
    for (const name of item.tags) tags.set(name, (tags.get(name) ?? 0) + 1);
    if (item.site) sites.set(item.site, (sites.get(item.site) ?? 0) + 1);
    kinds.add(item.kind);
  }
  return {
    hash: await splitDigest(text),
    bytes: encoder.encode(text).length,
    ...(parts.length ? { detail: parts[0], binding: await binding(index) } : {}),
    count: items.length,
    newest: items[0].savedAt,
    oldest: items.at(-1)!.savedAt,
    tags: [...tags],
    sites: [...sites],
    kinds: [...kinds],
    ids: items.map((item) => route(item.id)),
    filter: makeFilter(items),
  };
}

function checkCounts(entries: Counts, count: number, maxPerItem: number) {
  const labels = new Set<string>();
  check(Array.isArray(entries) && entries.length <= maxPerItem * count);
  let total = 0;
  for (const pair of entries) {
    check(Array.isArray(pair) && pair.length === 2);
    const [name, size] = pair;
    check(typeof name === 'string' && name && name.length <= 80 && name === name.trim().normalize('NFC'));
    check(!labels.has(name) && Number.isInteger(size) && size > 0 && size <= count);
    labels.add(name);
    total += size;
  }
  check(total <= maxPerItem * count);
}

function stamp(value: string) {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

// 公開時に各ページと突き合わせ、かつ今回もダイジェストが一致した目次の再読専用。
export function openVerifiedCatalog(input: string | object): Catalog {
  const catalog = (typeof input === 'string' ? JSON.parse(input) : input) as Catalog;
  only(catalog, ['version', 'scope', 'details', 'pages']);
  verifyOptions(catalog.scope, catalog.details);
  check(catalog.version === 3 && Array.isArray(catalog.pages) && catalog.pages.length <= maxParts);
  return catalog;
}

export function parseCatalog(text: string): Catalog {
  checkSharingSize(text);
  const catalog = openVerifiedCatalog(text);
  const ids = new Set<string>();
  const hashes = new Set<string>();
  let bytes = 0;
  let previous = '';
  for (const page of catalog.pages) {
    only(page, [
      'hash',
      'bytes',
      'detail',
      'binding',
      'count',
      'newest',
      'oldest',
      'tags',
      'sites',
      'kinds',
      'ids',
      'filter',
    ]);
    check(digest(page.hash) && !hashes.has(page.hash));
    hashes.add(page.hash);
    if (page.detail !== undefined || page.binding !== undefined) {
      check(digest(page.detail) && digest(page.binding) && !hashes.has(page.detail));
      hashes.add(page.detail);
    }
    check(Number.isInteger(page.bytes) && page.bytes > 0);
    check(Number.isInteger(page.count) && page.count > 0 && page.count <= maxCompactItems);
    bytes += page.bytes;
    if (bytes > maxBytes || ids.size + page.count > maxCompactItems)
      throw new RangeError('TrueFav search pages exceed the size limit');
    check(stamp(page.newest) && stamp(page.oldest) && page.newest >= page.oldest && page.oldest >= previous);
    previous = page.newest;
    check(Array.isArray(page.ids) && page.ids.length === page.count);
    for (const id of page.ids) {
      check(typeof id === 'string' && /^[a-f0-9]{16}$/.test(id) && !ids.has(id));
      ids.add(id);
    }
    checkCounts(page.tags, page.count, 32);
    checkCounts(page.sites, page.count, 1);
    if (!catalog.scope.all)
      check(page.tags.some(([name, n]) => name === catalog.scope.tag && n === page.count));
    check(Array.isArray(page.kinds) && page.kinds.length > 0 && page.kinds.length <= Math.min(4, page.count));
    check(new Set(page.kinds).size === page.kinds.length);
    check(
      page.kinds.every(
        (kind) =>
          kind === 'post' ||
          kind === 'bookmark' ||
          (kind === 'file' && catalog.scope.files) ||
          (kind === 'note' && catalog.scope.memos),
      ),
    );
    check(typeof page.filter === 'string' && page.filter.length <= 4 * Math.ceil(maxFilterBytes / 3));
    const bits = atob(page.filter);
    check(
      bits.length >= minFilterBytes &&
        bits.length <= maxFilterBytes &&
        (bits.length & (bits.length - 1)) === 0,
    );
    check(btoa(bits) === page.filter);
  }
  return catalog;
}

// 目次の記述をそのまま信じず、各ページの送信時に検査・再集計してから共有を確定する。
export async function verifyPage(catalog: Catalog, page: number, text: string): Promise<SplitIndex> {
  check(Number.isInteger(page) && page >= 0 && page < catalog.pages.length);
  const index = parseSplitIndex(text);
  check(encodeSplitIndex(index, true) === text);
  check(JSON.stringify(index.scope) === JSON.stringify(catalog.scope));
  check(JSON.stringify(index.details) === JSON.stringify(catalog.details));
  const actual = await describePage(index, text);
  check(JSON.stringify(actual) === JSON.stringify(catalog.pages[page]));
  return index;
}
