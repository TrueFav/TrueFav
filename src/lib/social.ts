import { UserError } from './user-error';
import { uiText } from './i18n';
import { domainTag, isManualOnlyUrl } from './domain-tags';

interface SocialInfo {
  name: string;
  labels: { like: string; bookmark: string; later?: string };
}

// ここはオフラインでも動く保存形式の一覧。自動取得の部品を外しても、この定義は残す。
// canonical は同じ投稿を指すURLから追跡用の情報を取り、一覧ページなどは除外する。
interface SocialFormat extends SocialInfo {
  origin: string;
  postAuthor?: boolean;
  canonical(url: URL): string | undefined;
}

const formats = {
  pixiv: {
    origin: 'https://www.pixiv.net',
    name: 'pixiv',
    labels: { like: uiText('いいね', 'Like'), bookmark: uiText('ブックマーク', 'Bookmark') },
    canonical(u): string | undefined {
      const path = pixivPath(u);
      if (artworkPath.test(path)) return u.origin + path;
      const id = u.searchParams.get('id');
      if (path === '/novel/show.php' && id && /^[1-9]\d{0,19}$/.test(id))
        return u.origin + path + '?id=' + id;
    },
  },

  youtube: {
    origin: 'https://www.youtube.com',
    name: 'YouTube',
    labels: {
      like: uiText('高評価', 'Like'),
      bookmark: uiText('再生リスト', 'Playlist'),
      later: uiText('後で見る', 'Watch later'),
    },
    canonical(u): string | undefined {
      const id = youtubeWatchId(u);
      if (id) return u.origin + '/watch?v=' + id;
    },
  },

  bluesky: {
    origin: 'https://bsky.app',
    name: 'Bluesky',
    labels: { like: uiText('いいね', 'Like'), bookmark: uiText('保存', 'Save') },
    postAuthor: true,
    canonical(u): string | undefined {
      const post = blueskyPost(u.pathname);
      if (post) return u.origin + '/profile/' + post.actor + '/post/' + post.key;
    },
  },

  misskey: {
    origin: 'https://misskey.io',
    name: 'Misskey',
    labels: { like: uiText('リアクション', 'Reaction'), bookmark: uiText('お気に入り', 'Favorite') },
    postAuthor: true,
    canonical(u): string | undefined {
      const id = /^\/notes\/([a-zA-Z0-9_-]{1,128})\/?$/.exec(u.pathname)?.[1];
      if (id) return u.origin + '/notes/' + id;
    },
  },

  instagram: {
    origin: 'https://www.instagram.com',
    name: 'Instagram',
    labels: { like: uiText('いいね', 'Like'), bookmark: uiText('保存', 'Save') },
    canonical(u): string | undefined {
      return instagramPost(u.pathname)?.url;
    },
  },

  tiktok: {
    origin: 'https://www.tiktok.com',
    name: 'TikTok',
    labels: { like: uiText('いいね', 'Like'), bookmark: uiText('セーブ', 'Save') },
    canonical(u): string | undefined {
      return tiktokPost(u.pathname)?.url;
    },
  },

  niconico: {
    origin: 'https://www.nicovideo.jp',
    name: uiText('ニコニコ動画', 'Niconico Video'),
    labels: {
      like: uiText('いいね！', 'Like'),
      bookmark: uiText('マイリスト', 'My List'),
      later: uiText('あとで見る', 'Watch later'),
    },
    canonical(u): string | undefined {
      return nicoPost('niconico', u.pathname)?.url;
    },
  },

  seiga: {
    origin: 'https://seiga.nicovideo.jp',
    name: uiText('ニコニコ静画', 'Niconico Seiga'),
    labels: { like: uiText('いいね！', 'Like'), bookmark: uiText('クリップ', 'Clip') },
    canonical(u): string | undefined {
      return nicoPost('seiga', u.pathname)?.url;
    },
  },

  mastodon: {
    origin: 'https://mastodon.social',
    name: 'Mastodon',
    labels: { like: uiText('お気に入り', 'Favorite'), bookmark: uiText('ブックマーク', 'Bookmark') },
    postAuthor: true,
    canonical(u): string | undefined {
      const status = mastodonStatus(u.pathname);
      if (status) return u.origin + '/@' + status.account + '/' + status.id;
    },
  },

  threads: {
    origin: 'https://www.threads.com',
    name: 'Threads',
    labels: { like: uiText('いいね', 'Like'), bookmark: uiText('保存', 'Save') },
    canonical(u): string | undefined {
      return threadsPost(u.pathname)?.url;
    },
  },

  reddit: {
    origin: 'https://www.reddit.com',
    name: 'Reddit',
    labels: { like: 'Upvote', bookmark: uiText('保存', 'Save') },
    canonical(u): string | undefined {
      return redditPost(u.pathname)?.url;
    },
  },
} satisfies Record<string, SocialFormat>;

export type SocialNetwork = keyof typeof formats;
export type CaptureService = 'x' | SocialNetwork;
export const socialNetworks = Object.keys(formats) as SocialNetwork[];
export const socialOrigins = Object.fromEntries(
  socialNetworks.map((id) => [id, formats[id].origin]),
) as Record<SocialNetwork, string>;

export const captureOrigins = { x: 'https://x.com', ...socialOrigins };
const knownDomains = new Set(Object.values(captureOrigins).map(domainTag));

export const socialInfo: Record<CaptureService, SocialInfo> = {
  x: { name: 'X', labels: { like: uiText('いいね', 'Like'), bookmark: uiText('ブックマーク', 'Bookmark') } },
  ...formats,
};

export type SocialAction = 'like' | 'bookmark' | 'later';

export interface SocialAuthor {
  name: string;
  handle: string;
}

// 古い配布版で使っていた識別子も、表示用の文字列として保存できる。
export interface SavedSocialSource {
  network: string;
  actions: SocialAction[];
  author?: SocialAuthor;
}

export interface SocialSource extends SavedSocialSource {
  network: SocialNetwork;
}

export function supportedActions(service: CaptureService): SocialAction[] {
  return Object.keys(socialInfo[service].labels) as SocialAction[];
}

// x.com と twitter.com は同じ設定を使う。Misskey と Mastodon はサーバーごとに設定を分ける。
export function actionSettingsKey(origin: string) {
  return 'truefav-actions:' + (origin === 'https://twitter.com' ? captureOrigins.x : origin);
}

export function captureActions(service: CaptureService, saved?: unknown): SocialAction[] {
  if (isManualOnlyUrl(captureOrigins[service])) return [];

  // 設定がない場合だけ初期値を使う。空の配列は利用者がすべての操作をオフにした状態。
  const options = supportedActions(service);
  if (saved === undefined) return service === 'x' ? ['like'] : options;
  return options.filter((action) => Array.isArray(saved) && saved.includes(action));
}

const domain = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/i;

// URL の形式だけで任意のサイトの連携が有効になることはない。
export type InstanceNetwork = 'misskey' | 'mastodon';

export function instanceOrigin(input: string, network: InstanceNetwork): string | undefined {
  const host = input
    .trim()
    .replace(/^https:\/\//i, '')
    .replace(/\/$/, '')
    .toLowerCase();
  if (!domain.test(host) || /(?:^|\.)(?:localhost|local|internal)$/.test(host)) return;

  const origin = 'https://' + host;
  if (isManualOnlyUrl(origin)) return;
  if (
    origin !== socialOrigins[network] &&
    (Object.values<string>(socialOrigins).includes(origin) ||
      ['x.com', 'twitter.com', 'public.api.bsky.app'].includes(host))
  )
    return;
  return origin;
}

export const misskeyOrigin = (input: string) => instanceOrigin(input, 'misskey');

export function networkForOrigin(origin: string, hint?: unknown): SocialNetwork | undefined {
  const fixed = socialNetworks.find((key) => socialOrigins[key] === origin);
  if (fixed) return fixed;
  if ((hint === 'misskey' || hint === 'mastodon') && instanceOrigin(origin, hint) === origin) return hint;
}

export function socialOrigin(input: string, hint?: SocialNetwork): string {
  if (!networkForOrigin(input, hint))
    throw new UserError(uiText('連携先を確認してください。', 'Check the connected site.'));
  return input;
}

export const blueskyDid = /^did:(?:plc:[a-z2-7]{24}|web:[a-z0-9.-]+)$/;

export function blueskyPost(path: string) {
  const match = /^\/profile\/([^/]{1,253})\/post\/([a-zA-Z0-9._:~-]{1,512})\/?$/.exec(path);
  if (!match) return;

  const actor = match[1].replace(/%3A/gi, ':').toLowerCase();
  if (blueskyDid.test(actor) || domain.test(actor)) return { actor, key: match[2] };
}

const pixivPath = (url: URL) =>
  url.pathname.replace(/^\/(?:en|ja|ko|zh|zh-tw|zh-cn)(?=\/)/i, '').replace(/\/$/, '');
const artworkPath = /^\/artworks\/([1-9]\d{0,19})$/;

// 共有リンクや貼り付けた URL も作品として認識する。自動保存の対象は別に判定する。
export function pixivArtworkId(href: string): string | undefined {
  if (!/^https?:\/\/(?:(?:www|m)\.)?pixiv\.net\//i.test(href)) return;
  const url = new URL(href);
  const path = pixivPath(url);

  if (path === '/member_illust.php') {
    const ids = url.searchParams.getAll('illust_id');
    return ids.length === 1 && /^[1-9]\d{0,19}$/.test(ids[0]) ? ids[0] : undefined;
  }
  return artworkPath.exec(path)?.[1] ?? /^\/i\/([1-9]\d{0,19})$/.exec(path)?.[1];
}

function youtubeWatchId(url: URL): string | undefined {
  if (url.pathname === '/watch' && url.searchParams.getAll('v').length !== 1) return;
  const id =
    url.pathname === '/watch'
      ? url.searchParams.get('v')
      : /^\/(?:shorts|live)\/([\w-]+)\/?$/.exec(url.pathname)?.[1];
  return id && /^[\w-]{11}$/.test(id) ? id : undefined;
}

// 手動保存には短縮 URL や埋め込み動画も含まれる。
// 自動保存の判定には、視聴ページだけを扱う youtubeWatchId を使う。
export function youtubeVideoId(href: string): string | undefined {
  if (!/^https?:\/\/(?:(?:(?:www|m|music)\.)?youtube\.com|youtu\.be)\//i.test(href)) return;
  const url = new URL(href);
  if (url.hostname === 'youtu.be') return /^\/([\w-]{11})\/?$/.exec(url.pathname)?.[1];
  return youtubeWatchId(url) ?? /^\/embed\/([\w-]{11})\/?$/.exec(url.pathname)?.[1];
}

// 投稿の固定リンクだけで表示に必要な情報を組み立てる。投稿者や本文を問い合わせない。
function instagramPost(path: string) {
  if (/^\/(?:direct|stories|accounts|explore|inbox)\//i.test(path)) return;
  const match = /^\/(?:([\w.]{1,30})\/)?(p|reel|reels|tv)\/([\w-]{1,64})\/?$/.exec(path);
  if (!match) return;

  const [, account, kind, id] = match;
  const type = kind === 'reels' ? 'reel' : kind;

  // 画像と動画が混在する /p/ の内容は URL から分からないため、表示上は画像に分類する。
  return {
    network: 'instagram',
    url: socialOrigins.instagram + '/' + type + '/' + id + '/',
    account,
    mediaType: type === 'p' ? 'image' : 'video',
    title:
      (type === 'reel'
        ? uiText('リール', 'Reel')
        : type === 'tv'
          ? uiText('動画', 'Video')
          : uiText('投稿', 'Post')) +
      ' · ' +
      id,
  } as const;
}

function tiktokPost(path: string) {
  const match = /^\/@([\w.]{1,32})\/(video|photo)\/([1-9]\d{0,19})\/?$/.exec(path);
  if (!match || match[1].endsWith('.')) return;

  const [, handle, type, id] = match;
  return {
    network: 'tiktok',
    url: socialOrigins.tiktok + '/@' + handle + '/' + type + '/' + id,
    mediaType: type === 'photo' ? 'image' : 'video',
    title:
      '@' +
      handle +
      uiText(' の', ' · ') +
      (type === 'photo' ? uiText('写真', 'Photo') : uiText('動画', 'Video')) +
      ' · ' +
      id,
  } as const;
}

function nicoPost(network: 'niconico' | 'seiga', path: string) {
  const id =
    network === 'niconico'
      ? /^\/watch\/((?:sm|so|nm)?[1-9]\d{0,19})\/?$/.exec(path)?.[1]
      : /^\/seiga\/(im[1-9]\d{0,19})\/?$/.exec(path)?.[1];
  if (id)
    return {
      network,
      url: socialOrigins[network] + (network === 'niconico' ? '/watch/' : '/seiga/') + id,
      mediaType: network === 'niconico' ? 'video' : 'image',
      title:
        (network === 'niconico' ? uiText('動画', 'Video') : uiText('イラスト', 'Illustration')) + ' · ' + id,
    } as const;
}

export function mediaPost(href: string) {
  if (/^https?:\/\/(?:(?:www\.|sp\.|seiga\.)?nicovideo\.jp|nico\.ms)\//i.test(href)) {
    const { hostname, pathname } = new URL(href);
    if (hostname === 'nico.ms')
      return pathname.startsWith('/im')
        ? nicoPost('seiga', '/seiga' + pathname)
        : nicoPost('niconico', '/watch' + pathname);
    return nicoPost(hostname === 'seiga.nicovideo.jp' ? 'seiga' : 'niconico', pathname);
  }

  if (!/^https:\/\/(?:www\.)?(?:instagram|tiktok)\.com\//i.test(href)) return;
  const url = new URL(href);
  return url.hostname.endsWith('instagram.com') ? instagramPost(url.pathname) : tiktokPost(url.pathname);
}

function threadsPost(path: string) {
  const match = /^\/@([\w.]{1,30})\/post\/([\w-]{1,64})\/?$/.exec(path);
  if (match)
    return {
      network: 'threads' as const,
      url: socialOrigins.threads + '/@' + match[1] + '/post/' + match[2],
      title: '@' + match[1] + uiText(' の投稿 · ', ' · Post · ') + match[2],
    };
}

function redditPost(path: string) {
  // コメントへの直接リンクを除き、投稿 ID の後ろに付くタイトルも取り除く。
  const match = /^\/(?:(r|user)\/([\w-]{1,64})\/)?comments\/([a-z0-9]{1,16})(?:\/[^/]+)?\/?$/i.exec(path);
  if (!match) return;

  const community = match[1] ? match[1] + '/' + match[2] : '';
  return {
    network: 'reddit' as const,
    url: socialOrigins.reddit + '/' + (community ? community + '/' : '') + 'comments/' + match[3] + '/',
    title: (community || 'Reddit') + ' · ' + match[3],
  };
}

// これらのサイトでは、利用者が投稿ページで選択した文章を説明に追加できる。
export function clipPost(href: string) {
  if (/^https:\/\/(?:www\.)?threads\.(?:com|net)\//i.test(href)) return threadsPost(new URL(href).pathname);
  if (/^https:\/\/(?:(?:www|old|new|m|mobile)\.)?reddit\.com\//i.test(href))
    return redditPost(new URL(href).pathname);
  return mediaPost(href);
}

export function clipTabTitle(url: string, tab?: { url?: string; title?: string }) {
  const clip = clipPost(tab?.url ?? '');
  if (!clip || clip.url !== url || !['niconico', 'seiga'].includes(clip.network)) return '';

  const title = (tab?.title ?? '')
    .replace(/\s*[-|｜–]\s*(?:ニコニコ動画|ニコニコ静画(?:\s*[(（]イラスト[)）])?)\s*$/i, '')
    .trim();
  return /^(?:ニコニコ動画|ニコニコ静画|Just a moment\.\.\.)$/i.test(title) ? '' : title.slice(0, 2048);
}

export function mastodonStatus(path: string) {
  const match = /^\/@([a-z0-9_]+(?:@[a-z0-9.-]+)?)\/([1-9]\d{0,19})\/?$/i.exec(path);
  if (match) return { account: match[1], id: match[2] };
}

// 選択した文章を別の投稿に付けないよう、操作したページとタブの投稿を照合する。
export function selectedMediaText(
  info: { pageUrl?: string; selectionText?: string; frameId?: number },
  tabUrl?: string,
) {
  if (info.frameId != null && info.frameId !== 0) return;
  const text = info.selectionText?.trim();
  const post = clipPost(info.pageUrl ?? '');
  if (!text || !post || post.url !== clipPost(tabUrl ?? '')?.url) return;
  return { url: post.url, title: '', text };
}

function resolveSocialLink(href: string, expectedOrigin?: string, hint?: unknown) {
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return;
  }

  if (u.username || u.password || (expectedOrigin !== undefined && u.origin !== expectedOrigin)) return;
  const network = networkForOrigin(u.origin, hint);
  if (!network) return;

  const url = formats[network].canonical(u);
  if (url) return { network, url };
}

export function socialLink(origin: string, href: string, hint?: SocialNetwork): string | undefined {
  return resolveSocialLink(href, origin, hint)?.url;
}

// 保存データを読み込むときも、投稿の URL と対応する操作の組み合わせを確認する。
export function socialSource(
  url: string,
  actions: unknown,
  source?: { network?: unknown; author?: unknown },
): SocialSource | undefined {
  if (!Array.isArray(actions)) return;
  const link = resolveSocialLink(url, undefined, source?.network);
  // 手動保存したYouTubeの視聴ページには、元のURLのまま操作履歴を追加できる。
  // 新規の自動取得は引き続き標準URLに限定する。
  if (!link || (link.url !== url && !(link.network === 'youtube' && source?.network === 'youtube'))) return;

  const selected = supportedActions(link.network).filter((a) => actions.includes(a));
  if (!selected.length) return;
  const result: SocialSource = { network: link.network, actions: selected };

  if (hasPostAuthor(link.network)) {
    const author = savedAuthor(source?.author);
    if (author) result.author = author;
  }
  return result;
}

export function hasPostAuthor(network?: string) {
  if (!network || !isKnownNetwork(network)) return false;
  const format: SocialFormat = formats[network];
  return !!format.postAuthor;
}

function savedAuthor(input: unknown): SocialAuthor | undefined {
  const user = input as Partial<SocialAuthor> | undefined;
  if (typeof user?.handle !== 'string' || !/^[^\s/<>\u0000-\u001f]{1,512}$/.test(user.handle)) return;
  const name = typeof user.name === 'string' ? user.name.trim().slice(0, 300) : '';
  return { name: name || user.handle, handle: user.handle };
}

// 復元・同期では配布元の違うカードも届く。既知のサービスには従来の検証を必ず使う。
// 未登録の識別子から監視対象やプロフィールのリンクを作ることはない。
export function readSavedSocial(url: string, input: unknown): SavedSocialSource | undefined {
  if (!input || typeof input !== 'object') return;
  const source = input as Partial<SavedSocialSource>;
  const { network, actions } = source;
  if (!Array.isArray(actions)) return;

  const known = socialSource(url, actions, source);
  if (known) return known;
  if (typeof network !== 'string' || !/^[a-z][a-z0-9_-]{0,63}$/.test(network)) return;
  if (network in captureOrigins || isManualOnlyUrl(url)) return;

  const page = new URL(url);
  if (page.protocol !== 'https:' || page.username || page.password || knownDomains.has(domainTag(url)))
    return;

  const allowed: SocialAction[] = ['like', 'bookmark', 'later'];
  const selected = allowed.filter((action) => actions.includes(action));
  if (!selected.length) return;
  const author = savedAuthor(source.author);
  return { network, actions: selected, ...(author && { author }) };
}

function isKnownNetwork(network: string): network is SocialNetwork {
  return Object.hasOwn(socialOrigins, network);
}

export function socialName(network: string) {
  return isKnownNetwork(network) ? socialInfo[network].name : network;
}

export function socialLabel(source: SavedSocialSource) {
  const network = source.network;
  const labels = isKnownNetwork(network)
    ? socialInfo[network].labels
    : {
        like: uiText('いいね', 'Like'),
        bookmark: uiText('保存', 'Save'),
        later: uiText('後で見る', 'Watch later'),
      };
  return socialName(network) + ' · ' + source.actions.map((a) => labels[a]).join(uiText('・', ' · '));
}
