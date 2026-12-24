import { openAsBlob } from 'node:fs';
import { stat } from 'node:fs/promises';
import { readBackupSnapshot } from '../src/lib/backup';
import {
  prepareArticle,
  searchArticles,
  unpack,
  type ArticleIndex,
  type ArticleBody,
} from '../src/lib/article-search';
import { relatedItems } from '../src/lib/bookmark';
import { domainTag, isSiteTag, siteName } from '../src/lib/domain-tags';
import { describeFile } from '../src/lib/file-card';
import { fileLink } from '../src/lib/file-links';
import { postAuthor, postText } from '../src/lib/post-details';
import { bookmarkCardTitle } from '../src/lib/pixiv';
import {
  artworkGranted,
  artworkSharingId,
  phixivAvailable,
  phixivImagePath,
  phixivLink,
} from '../src/lib/phixiv';
import { MAX_IMAGES } from '../src/lib/attachments';
import { canShareCard, requiresFilePermission, sharedCard } from '../src/lib/mcp-scope';
import { parseMcpRequest } from '../src/lib/mcp-request';
import { isNoteUrl } from '../src/lib/note-url';
import {
  bookmarkKind,
  canSearchArticleBody,
  filterPosts,
  fold,
  searchTerms,
  workTagGroup,
  type ArticleMatch,
} from '../src/lib/query';
import { QUERY_KINDS, type Bookmark, type Favorite, type Query } from '../src/lib/types';
import { demoArticles, demoPosts } from '../src/ui/demo';

export { siteName, phixivAvailable };
export { validArtworkId } from '../src/lib/phixiv';
export { parseInbox, MAX_INBOX_BYTES, MAX_REQUEST_BYTES } from '../src/lib/mcp-request';

export type Options = {
  file?: string;
  sites: string[];
  tags: string[];
  memos: boolean;
  articles: boolean;
  images: boolean;
  files?: boolean;
  phixiv?: boolean;
  phixivImages?: boolean;
  artworkGrants?: string[];
  inbox?: string;
  allowCreate?: boolean;
  allowTags?: boolean;
  allowAppend?: boolean;
  allowReplace?: boolean;
};
// validate で各ツールの定義と照合した後の引数。
type Args = {
  id?: string;
  index?: number;
  offset?: number;
  limit?: number;
  group?: 'personal' | 'work';
  query?: string;
  site?: string;
  tag?: string;
  author?: string;
  kind?: Query['kind'];
  sort?: Query['sort'];
  saved_from?: string;
  saved_to?: string;
  url?: string;
  title?: string;
  memo?: string;
  tags?: string[];
};
type Field =
  | { type: 'string'; description: string; minLength: 1; maxLength: number; enum?: string[] }
  | { type: 'array'; description: string; minItems: number; maxItems: number; items: Field }
  | { type: 'integer'; description: string; minimum: number; maximum: number };
type Tool = {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, Field>;
    required: string[];
    additionalProperties: false;
  };
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: false };
};

export class ToolError extends Error {}

const stringField = (description: string, maxLength = 200, values?: string[]): Field => ({
  type: 'string',
  description,
  minLength: 1,
  maxLength,
  ...(values && { enum: values }),
});
const integerField = (description: string, minimum: number, maximum: number): Field => ({
  type: 'integer',
  description,
  minimum,
  maximum,
});

// 一覧の limit は件数、本文の limit は文字数。続きの位置はどちらも offset で受け取る。
const offset = integerField('先頭からの位置。最初は0。続きは nextOffset を指定。', 0, 1_000_000_000);
const page = { offset, limit: integerField('表示件数。初期値は5件。', 1, 20) };
const id = stringField('search_bookmarks で取得したカードID。URLではありません。', 68);
const read = { id, offset, limit: integerField('1回の文字数。初期値は1200文字。', 1, 4000) };

const tool = (
  name: string,
  description: string,
  properties: Record<string, Field> = {},
  required: string[] = [],
): Tool => ({
  name,
  description,
  inputSchema: { type: 'object', properties, required, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
});

// ツールを許可する単位は起動引数で指定。AIからファイル名や変更前の版は受け取らない。
const operations = {
  create_bookmark: 'bookmark',
  create_note: 'note',
  add_tags: 'tags',
  append_memo: 'append',
  replace_memo: 'replace',
} as const;

function writeTools(options: Options): Tool[] {
  if (!options.inbox || !options.file || options.tags.length !== 1) return [];
  const available: Tool[] = [];
  function add(
    name: keyof typeof operations,
    description: string,
    fields: Record<string, Field>,
    required: string[],
  ) {
    const entry = tool(name, description + 'TrueFavでの反映前は未確定です。', fields, required);
    entry.annotations.readOnlyHint = false;
    entry.annotations.destructiveHint = name === 'replace_memo';
    available.push(entry);
  }

  const url = stringField('登録するページのHTTPまたはHTTPSのURL。', 8192);
  const title = stringField('タイトル。', 2048);
  const memo = stringField('保存したいメモの本文。', 20000);
  const tags: Field = {
    type: 'array',
    description: '付けるマイタグの一覧。共有用のタグを付けるとAIの検索対象になり得ます。',
    items: stringField('マイタグ名。', 80),
    minItems: 1,
    maxItems: 32,
  };
  if (options.allowCreate) {
    add('create_bookmark', 'URLを新規カードに登録する依頼を送ります。', { url, title, memo, tags }, ['url']);
    add('create_note', 'URLなしで新しいメモを保存する依頼を送ります。', { title, memo, tags }, ['memo']);
  }
  if (options.allowTags)
    add('add_tags', '共有中のカードにマイタグを追加する依頼を送ります。', { id, tags }, ['id', 'tags']);
  if (options.allowAppend)
    add('append_memo', '共有中のカードにメモを追記する依頼を送ります。', { id, memo }, ['id', 'memo']);
  if (options.allowReplace && options.memos)
    add(
      'replace_memo',
      '既存のメモの全文を置き換える提案を送ります。必ず利用者の承認が必要です。',
      { id, memo },
      ['id', 'memo'],
    );
  return available;
}

export function tools(options: Options): Tool[] {
  const viewing =
    options.file && phixivAvailable
      ? 'pixiv画像の確認を頼まれた時のみ、phixivImageUrl（1枚目）を優先し、なければphixivUrl（閲覧ページ）を使ってください。見えない部分は推測しないでください。'
      : '';
  const available = [
    tool(
      'search_bookmarks',
      'TrueFavの保存済みカードを検索します。新しい順で短い抜粋を返します。' +
        (options.articles ? '記事の検索用本文も対象です。' : '') +
        (options.memos ? 'メモも対象です。' : '') +
        viewing,
      {
        query: stringField(
          '検索語。空白でAND、-語で除外、二重引用符でフレーズ検索。作品タグも検索できます。',
          300,
        ),
        site: stringField('保存元のドメイン名。例 x.com、youtube.com。', 253),
        tag: stringField('マイタグの完全一致。例 参考資料。', 80),
        author: stringField('投稿者の表示名またはハンドルの部分一致。'),
        kind: stringField(
          'カードの種類。画像は image、動画は video。両方を含むX投稿はどちらにも該当します。' +
            (options.files ? '共有されたファイルカードは files。' : 'ファイルカードは共有されていません。'),
          16,
          [...QUERY_KINDS],
        ),
        saved_from: stringField('保存日がこの日以降。YYYY-MM-DD、端末の日付。', 10),
        saved_to: stringField('保存日がこの日以前。YYYY-MM-DD、端末の日付。', 10),
        sort: stringField('保存日時または公開日時の順。', 16, [
          'saved-desc',
          'saved-asc',
          'posted-desc',
          'posted-asc',
        ]),
        ...page,
      },
    ),
    tool(
      'get_bookmark',
      '保存済みの投稿・概要、作者、タグなどを返します。記事本文や外部の埋め込み内容は含みません。' +
        'mediaTypes は添付情報やURLによる分類です。元サイトの画像や動画は取得しません。' +
        (options.files ? 'ファイル情報は file に含まれます。端末のファイルにはURLがありません。' : '') +
        (options.images
          ? '共有された添付画像の枚数は attachmentCount、サムネイル番号は thumbnailIndex です。'
          : '') +
        (options.memos
          ? 'メモにも同じ文字範囲を適用します。続きを読むには memoNextOffset を offset に指定。'
          : '') +
        viewing,
      read,
      ['id'],
    ),
  ];
  // 有効なツールだけを公開する。同じ一覧をサーバー側の引数検証にも使用する。
  if (options.articles) {
    available.push(
      tool(
        'get_article',
        '指定カードの保存済み記事本文を分割して読みます。元サイトにはアクセスしません。',
        read,
        ['id'],
      ),
    );
  }

  if (options.images) {
    const index = integerField('共有された画像だけを数えた番号。1から attachmentCount まで。', 1, MAX_IMAGES);
    available.push(
      tool(
        'get_attachment',
        '利用者がMCP共有を許可した添付画像を1枚取得します。元サイトの画像は取得しません。',
        { id, index },
        ['id', 'index'],
      ),
    );
  }
  available.push(
    tool(
      'get_related',
      '保存したWebページと、そのリンクを紹介した保存済みのX投稿を相互に探します。' + viewing,
      { id, ...page },
      ['id'],
    ),
    tool('list_tags', '共有範囲内のマイタグ、または作品タグを件数の多い順に返します。', {
      group: stringField('初期値はマイタグ。', 8, ['personal', 'work']),
      ...page,
    }),
    tool('list_sources', '保存元ドメイン別の件数を返します。モバイル版などは集約します。', page),
    tool('get_statistics', '共有対象内の保存件数、保存期間、タグ数などを返します。'),
  );

  return [...available, ...writeTools(options)];
}

function validField(field: Field, value: unknown): boolean {
  if (field.type === 'array') {
    return (
      Array.isArray(value) &&
      value.length >= field.minItems &&
      value.length <= field.maxItems &&
      value.every((item) => validField(field.items, item))
    );
  }
  if (field.type === 'integer') {
    return (
      typeof value === 'number' &&
      Number.isSafeInteger(value) &&
      value >= field.minimum &&
      value <= field.maximum
    );
  }

  if (typeof value !== 'string' || !value.trim() || value.length > field.maxLength) return false;
  return !field.enum || field.enum.includes(value);
}

export function validate(tool: Tool, values: unknown): Args {
  const { properties, required } = tool.inputSchema;
  if (
    !values ||
    typeof values !== 'object' ||
    Array.isArray(values) ||
    required.some((k) => !Object.hasOwn(values, k))
  ) {
    throw new ToolError('引数または必須項目を確認してください。');
  }

  for (const [name, value] of Object.entries(values)) {
    if (!Object.hasOwn(properties, name)) throw new ToolError('未対応の引数です。');
    if (!validField(properties[name], value)) throw new ToolError(name + ' の値を確認してください。');
  }

  return values as Args;
}

// 保存元サイトはマイタグと別に集計する。作品に付いていたタグも区別する。
function personalTags(post: Favorite) {
  const site = domainTag(post.url);
  return post.tags.filter((tag) => !isSiteTag(tag, site));
}

function workTags(post: Favorite) {
  return post.kind === 'bookmark' ? (workTagGroup(post)?.tags ?? []) : [];
}

function authorHandle(post: Favorite) {
  return post.kind === 'post' ? post.author.handle : post.social?.author?.handle;
}

function localDay(iso: string) {
  const date = new Date(iso);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return [date.getFullYear(), month, day].join('-');
}

function checkDates(from?: string, to?: string) {
  for (const day of [from, to]) {
    if (!day) continue;
    // Date は 2/30 などを翌月の日付に補正するため、変換後も同じ日か確認する。
    const valid =
      /^\d{4}-\d{2}-\d{2}$/.test(day) &&
      Number.isFinite(Date.parse(day)) &&
      new Date(day).toISOString().slice(0, 10) === day;
    if (!valid) throw new ToolError('日付はYYYY-MM-DDで指定してください。');
  }

  if (from && to && from > to) throw new ToolError('保存日の範囲を確認してください。');
}

function paginate<T>(items: T[], args: Args) {
  const start = args.offset ?? 0;
  const end = start + (args.limit ?? 5);
  return { total: items.length, nextOffset: end < items.length ? end : null, items: items.slice(start, end) };
}

function sliceText(text: string, args: Args) {
  // 絵文字などのサロゲートペアを途中で切らないよう、コードポイント単位で数える。
  const points = Array.from(text);
  const start = args.offset ?? 0;
  const end = start + (args.limit ?? 1200);

  return {
    text: points.slice(start, end).join(''),
    length: points.length,
    nextOffset: end < points.length ? end : null,
  };
}

function excerpt(post: Favorite, query: string) {
  const words = searchTerms(query).filter((word) => !word.negative);

  for (const text of [postText(post), post.memo]) {
    if (!text) continue;
    const normalized = fold(text);
    const hit = words.find((word) => normalized.includes(word.term));
    if (!hit) continue;

    const start = Math.max(0, normalized.indexOf(hit.term) - 50);
    const end = start + 180;
    const body = normalized.length === text.length ? text : normalized;
    const snippet = body.slice(start, end).replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, '');
    return (start ? '…' : '') + snippet + (end < body.length ? '…' : '');
  }

  return sliceText(postText(post), { limit: 160 }).text;
}

type SharedData = {
  posts: Favorite[];
  indexes: Map<string, ArticleIndex>;
  bodies: Map<string, ArticleBody>;
  images: boolean;
  // 対象カードだけにキーを作る。値が undefined の場合は閲覧リンクのみ。
  permittedArtworks: ReadonlyMap<string, string | undefined>;
};

// 共有範囲を最初に適用する。検索、集計、関連カードの判定にも非公開の情報を渡さない。
async function loadSharedData(options: Options): Promise<SharedData> {
  const posts: Favorite[] = [];
  const indexes = new Map<string, ArticleIndex>();
  const bodies = new Map<string, ArticleBody>();
  const permittedArtworks = new Map<string, string | undefined>();

  const sites = new Set(options.sites.map(siteName));
  const tags = new Set(options.tags);
  if (sites.has('')) throw new ToolError('保存元のドメイン名を確認してください。');

  // サイトとマイタグの両方を指定した場合、両方の条件を満たすカードだけを通す。
  function allowed(post: Favorite) {
    if (!canShareCard(post, options.files, options.memos)) return false;
    if (sites.size && !sites.has(domainTag(post.url))) return false;
    return !tags.size || personalTags(post).some((tag) => tags.has(tag));
  }

  // カード自体を共有できても、メモや画像、記事本文はそれぞれの許可に従う。
  function include(post: Favorite, article?: { index: ArticleIndex; body: ArticleBody } | null) {
    const id = artworkSharingId(post);
    const permitted = permittedArtworks.has(post.id);
    const card = sharedCard(post, {
      ...options,
      phixiv: permitted,
      artworkGrants: id && permitted ? [id] : [],
    });
    if (!card) return;
    posts.push(card);

    // 通常のバックアップを直接指定しても、端末ファイルには本文検索や本文の取得を提供しない。
    if (
      article &&
      options.articles &&
      (!id || permitted) &&
      !isNoteUrl(card.url) &&
      fileLink(card.url)?.provider !== 'local'
    ) {
      indexes.set(post.id, article.index);
      bodies.set(post.id, article.body);
    }
  }

  if (options.file) {
    if (!(await stat(options.file)).isFile()) throw new Error('Invalid file');
    const file = await openAsBlob(options.file);
    let manual = false;
    const entries = await readBackupSnapshot(file, allowed, options.articles, (settings) => {
      if (!phixivAvailable) return;
      // 自動共有では行ごとに検査した許可だけを使う。旧形式も起動引数では拡張しない。
      manual = settings.phixiv === undefined;
      for (const [cardId, work] of settings.artworks) permittedArtworks.set(cardId, work.path);
    });
    for (const { post, article } of entries) {
      if (manual && artworkGranted(post, options))
        permittedArtworks.set(post.id, options.phixivImages === true ? phixivImagePath(post) : undefined);
      include(post, article?.item);
    }
  } else {
    for (const post of demoPosts().filter(allowed)) {
      const text = options.articles && demoArticles.get(post.url);
      const article = text ? await prepareArticle(post.id, { text, truncated: false }) : undefined;
      include(post, article);
    }
  }

  return { posts, indexes, bodies, images: options.images, permittedArtworks };
}

// 同じカードに同じラベルが複数あっても、件数は1件と数える。
function countLabels(posts: Favorite[], labels: (post: Favorite) => string[]) {
  const counts = new Map<string, number>();
  for (const post of posts) {
    for (const name of new Set(labels(post))) {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }

  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ja'));
}

function mediaTypes(post: Favorite, indexes: Map<string, ArticleIndex>) {
  const types = new Set<'image' | 'video'>();
  if (post.kind === 'post') {
    for (const media of post.media) types.add(media.type);
  } else {
    const kind = bookmarkKind(post, indexes);
    if (kind === 'image' || kind === 'video') types.add(kind);
  }

  if (post.attachments) types.add('image');
  return [...types];
}

function summary(post: Favorite, data: SharedData, detail = false) {
  const note = isNoteUrl(post.url);
  const file = post.kind === 'bookmark' ? describeFile(post) : undefined;
  const title =
    post.kind === 'post'
      ? postAuthor(post) + ' の投稿'
      : note
        ? post.title
        : (file?.title ?? bookmarkCardTitle(post));
  const local = post.kind === 'bookmark' ? post.file : undefined;

  return {
    id: post.id,
    title: detail ? title : sliceText(title, { limit: 280 }).text,
    mediaTypes: mediaTypes(post, data.indexes),
    ...(data.images && {
      attachmentCount: post.attachments?.images.length ?? 0,
      thumbnailIndex: post.attachments?.cover === undefined ? null : post.attachments.cover + 1,
    }),
    // 端末内の照合に使う内部URLを、開けるリンクとしてAIに渡さない。
    ...(note && { note: true }),
    ...(!note && !file?.local && { url: post.url, site: domainTag(post.url) }),
    ...(post.kind === 'bookmark' &&
      !file &&
      data.permittedArtworks.has(post.id) &&
      phixivLink(post.url, true, true, data.permittedArtworks.get(post.id))),
    ...(file && {
      file: {
        provider: file.provider,
        name: file.name,
        type: file.type,
        ...(local && { size: local.size, modified: local.modified }),
      },
    }),
    author: postAuthor(post),
    handle: authorHandle(post),
    savedAt: post.savedAt,
    postedAt: post.postedAt ?? null,
    hasArticle: data.indexes.has(post.id),
  };
}

// 本文を読み込まずに判定できる条件から先に絞り込む。
function filterCandidates(posts: Favorite[], args: Args) {
  const { site, tag, author, saved_from: from, saved_to: to } = args;
  checkDates(from, to);
  const domain = site && siteName(site);
  const authorQuery = author && fold(author);

  return posts.filter((post) => {
    if (site && domainTag(post.url) !== domain) return false;
    if (tag && !personalTags(post).includes(tag)) return false;

    if (authorQuery) {
      const name = postAuthor(post) + ' @' + (authorHandle(post) ?? '');
      if (!fold(name).includes(authorQuery)) return false;
    }

    if (from || to) {
      const saved = localDay(post.savedAt);
      if ((from && saved < from) || (to && saved > to)) return false;
    }
    return true;
  });
}

async function search(data: SharedData, args: Args) {
  const { query = '', kind, sort } = args;
  const { posts, indexes, bodies } = data;
  const candidates = filterCandidates(posts, args);
  // 本文検索が必要なときだけ、絞り込んだカードの保存済み記事を調べる。
  let matches: Map<string, ArticleMatch> | undefined;
  if (query && indexes.size && canSearchArticleBody(kind)) {
    const pages = candidates.filter((post): post is Bookmark => post.kind === 'bookmark');
    matches = await searchArticles(
      pages,
      indexes,
      query,
      async (ids) => ids.map((id) => bodies.get(id)),
      new AbortController().signal,
    );
  }

  const results = filterPosts(candidates, { text: query, kind, sort }, matches, indexes);
  const page = paginate(results, args);
  return {
    ...page,
    items: page.items.map((post) => ({
      ...summary(post, data),
      excerpt: matches?.get(post.id)?.excerpt ?? excerpt(post, query),
    })),
  };
}

function bookmarkDetail(post: Favorite, data: SharedData, args: Args) {
  const memo = post.memo && sliceText(post.memo, args);
  return {
    ...summary(post, data, true),
    ...sliceText(postText(post), args),
    tags: personalTags(post),
    workTags: workTags(post),
    ...(memo && { memo: memo.text, memoLength: memo.length, memoNextOffset: memo.nextOffset }),
  };
}

function attachment(post: Favorite, args: Args) {
  // 利用者に見せる番号は共有された画像だけを 1 から数える。
  const image = post.attachments?.images[Number(args.index) - 1];
  if (!image?.share) throw new ToolError('指定の画像は共有範囲内にありません。');
  return { id: post.id, index: args.index, data: image.data };
}

async function articleText(post: Favorite, data: SharedData, args: Args) {
  const body = data.bodies.get(post.id);
  const index = data.indexes.get(post.id);
  if (!body || !index) throw new ToolError('このカードに保存された記事本文はありません。');
  return { id: post.id, url: post.url, truncated: index.truncated, ...sliceText(await unpack(body), args) };
}

// 個別のカードや関連先を探すための一覧も、共有を許可されたデータだけから作る。
export async function openLibrary(options: Options) {
  const data = await loadSharedData(options);
  const { posts, indexes } = data;
  const byId = new Map(posts.map((post) => [post.id, post]));
  const related = relatedItems(posts);
  const personal = countLabels(posts, personalTags);
  const work = countLabels(posts, workTags);
  const sources = countLabels(posts, (post) => {
    const domain = isNoteUrl(post.url) ? '' : domainTag(post.url);
    return domain ? [domain] : [];
  });

  function statistics() {
    const sorted = filterPosts(posts);
    return {
      cards: posts.length,
      sources: sources.length,
      tags: personal.length,
      workTags: work.length,
      ...(options.files && { files: posts.filter(requiresFilePermission).length }),
      ...(data.images && {
        images: posts.reduce((total, post) => total + (post.attachments?.images.length ?? 0), 0),
      }),
      articles: indexes.size,
      oldest: sorted.at(-1)?.savedAt ?? null,
      newest: sorted[0]?.savedAt ?? null,
    };
  }

  // 一覧や集計はカードの指定がいらないので、ID を調べる前に返す。
  return async function runTool(name: string, args: Args) {
    if (Object.hasOwn(operations, name)) {
      const entry = writeTools(options).find((tool) => tool.name === name);
      if (!entry) throw new ToolError('この設定では使えない操作です。');
      const op = operations[name as keyof typeof operations];
      const target = args.id && byId.get(args.id);
      if (op !== 'bookmark' && op !== 'note' && !target)
        throw new ToolError('指定のカードは共有範囲内にありません。');
      if (op === 'replace' && target && artworkSharingId(target) && !data.permittedArtworks.has(target.id))
        throw new ToolError('この作品のメモは共有されていないため、置き換えられません。');

      // 入力・権限を検証して依頼だけを準備する。共有ファイルが変わっていないかは追記前に再確認する。
      try {
        return parseMcpRequest({
          ...args,
          requestId: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
          op,
          ...(target && { base: target.updatedAt }),
        });
      } catch {
        throw new ToolError('変更内容を確認してください。');
      }
    }
    switch (name) {
      case 'search_bookmarks':
        return search(data, args);
      case 'list_tags':
        return paginate(args.group === 'work' ? work : personal, args);
      case 'list_sources':
        return paginate(sources, args);
      case 'get_statistics':
        return statistics();
    }

    // 個別取得も、共有が許可されたカードだけから ID を引く。
    const post = byId.get(String(args.id));
    if (!post) throw new ToolError('指定のカードは共有範囲内にありません。');

    if (name === 'get_bookmark') return bookmarkDetail(post, data, args);
    if (name === 'get_attachment' && options.images) return attachment(post, args);
    if (name === 'get_article' && options.articles) return articleText(post, data, args);
    if (name === 'get_related') {
      const page = paginate(related.get(post.id) ?? [], args);
      return { ...page, items: page.items.map((item) => summary(item, data)) };
    }

    throw new ToolError('未対応の操作です。');
  };
}
