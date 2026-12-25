import { uiText } from './i18n';
import type { Bookmark, Favorite } from './types';
import { isPixivWorkBookmark } from './pixiv';
import { blueskyPost, clipPost, mastodonStatus, socialLink, socialOrigins, youtubeVideoId } from './social';
import { isManualOnlyUrl } from './domain-tags';
import { youtubeChannelUrl, youtubeNameLink } from './youtube';
import { xPermalinkHandle } from '../integrations/x/permalink';

// 取得時のURLは残しておき、手動設定を解除したら元のアイコンに戻す。
export function postAvatar(item: Favorite): string | undefined {
  return item.avatarOverride || (item.kind === 'post' ? item.author.avatarUrl : undefined);
}

// 投稿者が不明な場合、ページのタイトルやサイト名、埋め込みの内容を投稿者欄に入れない。
export function recordedAuthor(item: Favorite): string {
  if (item.authorOverride !== undefined) return item.authorOverride;
  if (item.kind === 'post') return item.author.name;

  const name =
    item.social?.author?.name || item.pixiv?.author || item.nicoAuthor?.name || item.instagram?.author;
  if (name) return name;

  const clip = clipPost(item.url);
  if (clip?.network === 'tiktok' || clip?.network === 'threads')
    return new URL(clip.url).pathname.split('/')[1];
  return '';
}

// URLから読み取れるIDは端末内の表示・検索用。編集で空にした欄を復活させず、
// 取得済みの投稿者情報やAI共有用のデータにも書き込まない。
export function linkedXHandle(item: Favorite): string | undefined {
  if (item.kind !== 'bookmark' || item.file || item.authorOverride === '') return;
  const handle = xPermalinkHandle(item.url);
  if (handle) return '@' + handle;
}

export function postAuthor(item: Favorite): string {
  return recordedAuthor(item) || linkedXHandle(item) || '';
}

export function searchableHandle(item: Favorite): string | undefined {
  const handle = item.kind === 'post' ? item.author.handle : item.social?.author?.handle;
  return handle ? '@' + handle : linkedXHandle(item);
}

// 表示名は編集でき、同名の投稿者もいる。
// プロフィールへのリンクは、投稿者の ID やハンドル、投稿 URL から特定できる場合だけ作る。
export function authorProfile(item: Favorite): string | undefined {
  if (item.kind === 'post') {
    if (/^\w{1,80}$/.test(item.author.handle)) return 'https://x.com/' + item.author.handle;
    return;
  }

  const url = new URL(item.url);
  if (url.username || url.password || url.port || !/^https?:$/.test(url.protocol)) return;
  const { hostname, pathname, origin } = url;

  const handle = xPermalinkHandle(item.url);
  if (handle) return 'https://x.com/' + handle;

  if (
    item.pixiv?.authorId &&
    /^[1-9]\d{0,19}$/.test(item.pixiv.authorId) &&
    socialLink(socialOrigins.pixiv, item.url)
  ) {
    return socialOrigins.pixiv + '/users/' + item.pixiv.authorId;
  }

  const clip = clipPost(item.url);
  if (clip?.network === 'seiga' || clip?.network === 'niconico') {
    const id = item.nicoAuthor?.id;
    if (!id) return;
    if (clip.network === 'niconico' && /^ch[1-9]\d{0,19}$/.test(id)) return 'https://ch.nicovideo.jp/' + id;
    if (/^[1-9]\d{0,19}$/.test(id))
      return clip.network === 'seiga'
        ? socialOrigins.seiga + '/user/illust/' + id
        : socialOrigins.niconico + '/user/' + id;
    return;
  }

  if (origin === socialOrigins.bluesky) {
    const actor = blueskyPost(pathname)?.actor;
    if (actor) return origin + '/profile/' + actor;
    return;
  }

  const network = item.social?.network;
  if (network === 'misskey' && socialLink(origin, item.url, network)) {
    const handle = item.social?.author?.handle;
    const account = handle && /^([\w-]{1,128})(?:@([a-z0-9.-]{1,253}))?$/i.exec(handle);
    if (!account) return;
    const [, user, host] = account;
    // 別のサーバーの投稿者でも、ノートを保存したサーバー上のプロフィールを開く。
    return origin + '/@' + user + (host && host.toLowerCase() !== hostname ? '@' + host : '');
  }

  if (
    (network === 'mastodon' || origin === socialOrigins.mastodon) &&
    socialLink(origin, item.url, 'mastodon')
  ) {
    const status = mastodonStatus(pathname);
    if (status) return origin + '/@' + status.account;
  }

  if (clip?.network === 'tiktok' || clip?.network === 'threads') {
    return socialOrigins[clip.network] + '/' + new URL(clip.url).pathname.split('/')[1];
  }

  if (clip?.network === 'instagram') {
    const account =
      clip.account ??
      /^@([\w.]{1,30})$/.exec(item.instagram?.author ?? '')?.[1] ??
      /^@([\w.]{1,30})$/.exec(item.authorOverride ?? '')?.[1];
    if (account && !account.startsWith('.') && !account.endsWith('.') && !account.includes('..'))
      return socialOrigins.instagram + '/' + account + '/';
  }

  if (clip?.network === 'reddit') {
    const user =
      /^\/user\/([\w-]{1,64})\/comments\//i.exec(pathname)?.[1] ??
      /^\/?u\/([\w-]{1,64})$/i.exec(item.authorOverride ?? '')?.[1];
    if (user) return socialOrigins.reddit + '/user/' + user + '/';
  }

  if (/^(?:(?:www|m|mobile|mbasic|web)\.)?facebook\.com$/.test(hostname)) {
    const user = /^\/([a-z0-9.]+)\/(?:posts|videos)\/[\w-]+\/?$/i.exec(pathname)?.[1];
    if (user && !user.startsWith('.') && !/^(?:groups|watch|pages|share|events|marketplace)$/i.test(user))
      return 'https://www.facebook.com/' + user;
  }

  // 未設定のカードでは従来の @ハンドルも使う。空文字で解除したリンクは復活させない。
  if (youtubeVideoId(item.url)) {
    if (item.youtubeChannel !== undefined) return youtubeChannelUrl(item.youtubeChannel);
    return youtubeNameLink(item.authorOverride ?? '');
  }
}

export function postText(item: Favorite): string {
  // pixiv の自動生成された概要は表示しない。手書きのキャプションは表示と検索に使う。
  return item.kind === 'bookmark' && !item.textEdited && isPixivWorkBookmark(item) ? '' : item.text;
}

export function isSocialBookmark(page: Pick<Bookmark, 'url' | 'social' | 'pixiv'>): boolean {
  if (!page.url) return false;

  // X の投稿 URL を貼り付けて保存した場合、連携の記録がないため URL から判定する。
  if (
    /^https?:\/\/(?:(?:www|mobile)\.)?(?:x|twitter)\.com\/(?:[\w]+|i\/web)\/status\/\d+(?:[/?#]|$)/i.test(
      page.url,
    )
  )
    return true;

  return !!(
    page.social ||
    clipPost(page.url) ||
    isManualOnlyUrl(page.url) ||
    isPixivWorkBookmark(page) ||
    youtubeVideoId(page.url) ||
    socialLink(new URL(page.url).origin, page.url)
  );
}

export function bodyLabel(url: string) {
  const network = clipPost(url)?.network;
  if (network === 'instagram' || network === 'tiktok' || isPixivWorkBookmark({ url }))
    return uiText('キャプション', 'Caption');
  if (network === 'niconico' || network === 'seiga' || youtubeVideoId(url))
    return uiText('投稿の説明', 'Description');
  return uiText('投稿本文', 'Post text');
}
