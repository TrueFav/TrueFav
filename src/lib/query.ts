import type { Bookmark, Favorite, Query } from './types';
import { attachmentSummary } from './attachment-summary';
import { isPixivWorkBookmark } from './pixiv';
import { clipPost, hasPostAuthor, mediaPost, pixivArtworkId, socialLabel, youtubeVideoId } from './social';
import { inlineLinks } from './text-links';
import { domainTag, isSiteTag, siteName, sourceSite, unorganized } from './domain-tags';
import { postText, recordedAuthor, searchableHandle } from './post-details';
import { dropboxReferenceId, fileLink } from './file-links';
import { describeFile } from './file-card';
import { isNoteUrl } from './note-url';
import { matchesAuthor } from './author-filter';
import { journalMode, matchesJournal } from './journal-filter';

export const fold = (s: string) => s.normalize('NFKC').toLocaleLowerCase('ja');

// 例として「京都 "朝の散歩" -雨」では「朝の散歩」をひとまとまりにし、「雨」を含む項目を除く。
export function searchTerms(text = '') {
  return (text.match(/-?"[^"]+"|\S+/g) ?? [])
    .map((word) => {
      const negative = word.startsWith('-') && word.length > 1;
      return { negative, term: fold((negative ? word.slice(1) : word).replace(/^"|"$/g, '')) };
    })
    .filter((word) => word.term);
}

export interface ArticleMatch {
  terms: Set<string>;
  excerpt?: string;
}

// 端末の検索情報に一致した語は現在のカードにだけ使う。記事の索引や抜粋には混ぜない。
export type FileMatches = ReadonlyMap<Bookmark, ReadonlySet<string>>;

// note の記事は、URL を貼り付けただけでもページを開かずに判別できる。
export function isNoteArticleUrl(href: string): boolean {
  return /^https?:\/\/(?:www\.)?note\.com\/(?:[\w-]+\/)?n\/[\w-]+\/?(?:[?#]|$)/i.test(href);
}

export function workTagGroup(p: Bookmark) {
  if (p.pixiv?.tags?.length) return { site: 'pixiv' as const, tags: p.pixiv.tags };
  if (!p.nicoTags?.length) return;

  const site = mediaPost(p.url)?.network;
  if (site === 'niconico' || site === 'seiga') return { site, tags: p.nicoTags } as const;
}

export function bookmarkSearchText(p: Bookmark) {
  if (isNoteUrl(p.url))
    return fold([p.title, p.memo, p.notePath, ...(p.noteAliases ?? [])].filter(Boolean).join(' '));
  const file = describeFile(p);
  return fold(
    [
      postText(p),
      p.memo ?? '',
      p.title,
      file?.local || dropboxReferenceId(p.url) ? '' : p.url,
      ...(file ? [file.name, file.label, file.source, file.format] : []),
      p.social ? socialLabel(p.social) : '',
      recordedAuthor(p),
      searchableHandle(p) ?? p.youtubeChannel ?? '',
      p.pixiv?.title ?? '',
      ...(p.pixiv?.tags ?? p.nicoTags ?? []).map((tag) => '#' + tag),
      clipPost(p.url)?.title ?? '',
    ].join(' '),
  );
}

// 検索結果に入るのは一致した記事だけ。カードの種類は、検索する前から使える全件分の索引で判定する。
type ArticleIndexLookup = Pick<ReadonlyMap<string, unknown>, 'has'>;

export function bookmarkKind(page: Bookmark, indexes?: ArticleIndexLookup) {
  if (isNoteUrl(page.url)) return 'text';
  if (fileLink(page.url)) return 'files';
  if (pixivArtworkId(page.url)) return 'image';
  if (youtubeVideoId(page.url)) return 'video';
  const media = mediaPost(page.url);
  if (media) return media.mediaType;
  if (isPixivWorkBookmark(page)) return 'text'; // pixiv novel
  if (page.social) return page.social.author || page.text ? 'post' : undefined;
  if (isNoteArticleUrl(page.url) || indexes?.has(page.id)) return 'articles';
}

// 従来の「未整理」は種類の一つだった。新しい一覧では種類と独立に指定できる。
export function onlyUntagged(q: Query) {
  return q.untagged === true || q.kind === 'untagged';
}

export function canSearchArticleBody(kind: Query['kind']) {
  return !kind || kind === 'all' || kind === 'articles' || kind === 'files' || kind === 'untagged';
}

function hasBookmarkLink(page: Bookmark): boolean {
  const post = clipPost(page.url);
  if (post) return inlineLinks(page.text).some(({ url }) => clipPost(url)?.url !== post.url);
  const video = youtubeVideoId(page.url);
  if (!video && !hasPostAuthor(page.social?.network)) return false;
  return inlineLinks(page.text).some(
    ({ url }) => url !== page.url && (!video || youtubeVideoId(url) !== video),
  );
}

// 同じカードを何度も検索するため、比較用の文字列を一時保存する。
// カードが編集で置き換わると、古い文字列も WeakMap から解放できる。
export type SearchCache = WeakMap<Favorite, string> & {
  extraTerms?(card: Favorite): string[];
};

export function searchText(p: Favorite, cache?: SearchCache) {
  const hit = cache?.get(p);
  if (hit !== undefined) return hit;

  let text =
    p.kind === 'bookmark'
      ? bookmarkSearchText(p)
      : fold([p.text, p.memo ?? '', recordedAuthor(p), searchableHandle(p), ...p.links].join(' '));

  // 一覧と記事本文の候補選びで、画面固有の検索語も同じように照合する。
  const extra = cache?.extraTerms?.(p);
  if (extra?.length) text += ' ' + fold(extra.join(' '));
  if (text.length <= 8192) cache?.set(p, text);
  return text;
}

function matchingPosts<T extends Favorite>(
  posts: T[],
  q: Query = {},
  articles?: ReadonlyMap<string, ArticleMatch>,
  indexes?: ArticleIndexLookup,
  cache?: SearchCache,
  files?: FileMatches,
) {
  const words = searchTerms(q.text);
  const untagged = onlyUntagged(q);
  const journal = journalMode(q);
  let scopeSize = 0;

  const rows = posts.filter((p) => {
    if (p.deletedAt || p.trashedAt) return false;
    if (!matchesJournal(p, journal)) return false;
    scopeSize++;
    if (q.tags?.length && !q.tags.some((t) => p.tags.includes(t))) return false;
    if (q.sourceSite && sourceSite(p) !== q.sourceSite) return false;
    if (untagged && !unorganized(p)) return false;
    if (q.author && !matchesAuthor(p, q.author)) return false;

    // 同じ名前の作品タグでも、pixiv とニコニコでは別の絞り込みとして扱う。
    if (q.workTag) {
      const group = p.kind === 'bookmark' && workTagGroup(p);
      if (!group || group.site !== q.workTag.site || !group.tags.includes(q.workTag.name)) return false;
    }

    if (words.length) {
      const haystack = searchText(p, cache);
      const body =
        p.kind === 'bookmark' && articles?.size && !isPixivWorkBookmark(p) ? articles.get(p.id) : undefined;
      const file = p.kind === 'bookmark' ? files?.get(p) : undefined;

      // 必要な語がどこにもない場合と、除外したい語がどこかにある場合は、どちらも候補から外す。
      const contains = (term: string) =>
        haystack.includes(term) || !!body?.terms.has(term) || !!file?.has(term);
      if (words.some(({ negative, term }) => negative === contains(term))) return false;
    }

    if (!q.kind || q.kind === 'all' || q.kind === 'untagged') return true;

    // 後から画像を添付したカードは「画像」に含め、「テキスト」だけの一覧から外す。
    if ((q.kind === 'image' || q.kind === 'text') && attachmentSummary(p)) {
      if (q.kind === 'image') return true;
      if (q.kind === 'text') return false;
    }

    if (p.kind === 'bookmark') {
      if (q.kind === 'links') return hasBookmarkLink(p);
      const kind = bookmarkKind(p, indexes);
      // 以前に本文を保存したクラウドのカードは「記事」からも引き続き探せる。
      if (kind === 'files' && q.kind === 'articles') return !!indexes?.has(p.id);
      if (kind === 'post') return q.kind === 'text' && !hasBookmarkLink(p);
      return q.kind === kind;
    }

    if (q.kind === 'image' || q.kind === 'video') return p.media.some((item) => item.type === q.kind);
    if (q.kind === 'links') return p.links.length > 0;
    return q.kind === 'text' && !p.media.length && !p.links.length;
  });
  return { rows, scopeSize };
}

// 並べ替えるのは抽出後の配列だけ。元の一覧は編集や同期でも使う。
function sortMatches<T extends Favorite>(matches: T[], sort: Query['sort']) {
  const byPostDate = sort?.startsWith('posted');
  const direction = sort?.endsWith('asc') ? 1 : -1;

  // 保存日時はUTCのISO文字列。時刻が同じときは、昇順でも降順でもID順にする。
  const bySave = (a: Favorite, b: Favorite) => {
    if (a.savedAt === b.savedAt) return a.id.localeCompare(b.id);
    return a.savedAt < b.savedAt ? -direction : direction;
  };
  if (!byPostDate) return matches.sort(bySave);

  // 時刻がない日付はその日の午前0時として扱う。日時が不明なものは昇順でも降順でも末尾に集める。
  const times = new Map<Favorite, number>();
  for (const item of matches) {
    const value = item.postedAt;
    if (value) times.set(item, Date.parse(value.length === 10 ? value + 'T00:00' : value));
  }

  return matches.sort((a, b) => {
    const x = times.get(a),
      y = times.get(b);
    if (x === undefined || y === undefined)
      return Number(x === undefined) - Number(y === undefined) || bySave(a, b);
    return direction * (x - y) || bySave(a, b);
  });
}

export function filterPosts<T extends Favorite>(
  posts: T[],
  q: Query = {},
  articles?: ReadonlyMap<string, ArticleMatch>,
  indexes?: ArticleIndexLookup,
  cache?: SearchCache,
): T[] {
  return sortMatches(matchingPosts(posts, q, articles, indexes, cache).rows, q.sort);
}

// 一覧は保存や編集のたびに新しい配列に入れ替わる。日誌を除いた通常の一覧でも
// 表示範囲内の全件の順序を覚えておき、入力のたびに並べ替える作業を省く。
export function createLibraryQuery(cache: SearchCache) {
  type Order = {
    source: Favorite[];
    sort: Query['sort'];
    journal: ReturnType<typeof journalMode>;
    rows: Favorite[];
  };
  let order: Order | undefined;

  return function search(
    posts: Favorite[],
    q: Query,
    articles?: ReadonlyMap<string, ArticleMatch>,
    indexes?: ArticleIndexLookup,
    files?: FileMatches,
  ) {
    const journal = journalMode(q);
    if (
      order?.source === posts &&
      order.sort === q.sort &&
      (order.journal === 'include' || order.journal === journal)
    ) {
      return matchingPosts(order.rows, q, articles, indexes, cache, files).rows;
    }

    // 以前のカードを保持しない。部分的な検索結果を次の検索の母集団にもしない。
    order = undefined;
    const { rows, scopeSize } = matchingPosts(posts, q, articles, indexes, cache, files);
    const sorted = sortMatches(rows, q.sort);
    if (rows.length === scopeSize) order = { source: posts, sort: q.sort, journal, rows: sorted };
    return sorted;
  };
}

// 絞り込み後のカードだけをピン順に並べる。ほかのカードの並び順は保つ。
export function orderLibraryRows(rows: Favorite[], pins: ReadonlySet<string>, pinnedOnly = false) {
  if (!rows.length || !pins.size) return pinnedOnly ? [] : rows;
  const top = new Map<string, Favorite>();
  const rest: Favorite[] = [];
  for (const row of rows) {
    if (pins.has(row.id)) top.set(row.id, row);
    else if (!pinnedOnly) rest.push(row);
  }
  if (!top.size) return pinnedOnly ? [] : rows;
  const first: Favorite[] = [];
  for (const id of pins) {
    const row = top.get(id);
    if (row) first.push(row);
    if (first.length === top.size) break;
  }
  return rest.length ? first.concat(rest) : first;
}

function sortedCounts(counts: Map<string, number>) {
  return [...counts]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'ja'));
}

// 保存元の件数は、カードの URL と一致するタグが付いている場合に1件だけ加算する。
export function summarizeTags(posts: Favorite[]) {
  let untagged = 0;
  const domains = new Set<string>();
  const personal = new Map<string, number>();
  const sites = new Map<string, number>();

  for (const p of posts) {
    if (p.deletedAt || p.trashedAt) continue;
    const site = domainTag(p.url);
    if (site) domains.add(site);

    let assigned = false;
    let hasPersonalTag = false;
    for (const tag of p.tags) {
      if (isSiteTag(tag, site)) assigned = true;
      else {
        hasPersonalTag = true;
        personal.set(tag, (personal.get(tag) ?? 0) + 1);
      }
    }
    if (!hasPersonalTag) untagged++;
    if (assigned) sites.set(site, (sites.get(site) ?? 0) + 1);
  }

  for (const tag of personal.keys()) if (domains.has(siteName(tag))) personal.delete(tag);
  return { groups: { tags: sortedCounts(personal), sites: sortedCounts(sites) }, untagged };
}

export function tagGroups(posts: Favorite[]) {
  return summarizeTags(posts).groups;
}

export function tagSuggestions(posts: Favorite[]): string[] {
  return tagGroups(posts).tags.map(({ tag }) => tag);
}
