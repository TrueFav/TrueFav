import { uiText } from './i18n';
import { clipPost, youtubeVideoId } from './social';
import type { Favorite } from './types';
import { UserError } from './user-error';
import { safeUrl } from './validation';

// 比較用にだけ使う。カードのURL、ID、同期先のファイル名は変えない。
// 順番、エスケープ、同名パラメーター、ページ内の位置も意味を持ち得る。
const tracking =
  /^(?:utm_(?:source|medium|campaign|term|content|id|source_platform|creative_format|marketing_tactic)|fbclid|gclid|dclid|msclkid)=/i;

export function savedLinkKey(value: string): string {
  const href = safeUrl(value);
  if (!href || href.startsWith('https://files.truefav.invalid/')) return '';
  const media = clipPost(href);
  if (media) return media.url;

  const url = new URL(href);
  if (url.search) {
    const fields = url.search.slice(1).split('&');
    const keep = fields.filter((field) => !tracking.test(field));
    if (fields.length !== keep.length) url.search = keep.length ? '?' + keep.join('&') : '';
  }
  if (url.port || url.hash) return url.href;

  // アカウント名の変更前後や旧ドメインでも、同じ投稿IDなら同一。
  // 引用先や本文にある別URLは関連カード扱いのまま。
  if (/^(?:(?:www|mobile)\.)?(?:twitter|x)\.com$/.test(url.hostname)) {
    const id = /^\/(?:\w{1,80}|i\/web)\/status\/(\d{1,30})\/?$/.exec(url.pathname)?.[1];
    if (id && [...url.searchParams.keys()].every((key) => key === 's' || key === 't')) return 'x:' + id;
  }

  // 再生位置、プレイリスト、特定のコメントを指すURLは別に保存できる。
  const video = youtubeVideoId(url.href);
  if (
    video &&
    [...url.searchParams.keys()].every(
      (key) => key === 'si' || key === 'feature' || (url.pathname === '/watch' && key === 'v'),
    )
  )
    return 'https://www.youtube.com/watch?v=' + video;
  return url.href;
}

// 入力のたびに一覧の全URLを解析し直さない。破棄したカードは保持しない。
const keys = new WeakMap<Favorite, { url: string; key: string }>();

export function findSavedLink(posts: readonly Favorite[], url: string, trash = false): Favorite | undefined {
  const key = savedLinkKey(url);
  if (!key) return;
  let alias: Favorite | undefined;
  for (const post of posts) {
    if (post.deletedAt || !!post.trashedAt !== trash) continue;
    if (post.url === url) return post;
    if (alias) continue;
    let cached = keys.get(post);
    if (cached?.url !== post.url) {
      cached = { url: post.url, key: savedLinkKey(post.url) };
      keys.set(post, cached);
    }
    if (cached.key === key) alias = post;
    else if (post.kind === 'bookmark' && post.originalShortUrl && savedLinkKey(post.originalShortUrl) === key)
      alias = post;
  }
  return alias;
}

export class SavedLinkError extends UserError {
  readonly id: string;
  readonly trashed: boolean;

  constructor(post: Favorite) {
    super(
      post.trashedAt
        ? post.kind === 'post'
          ? uiText(
              'この投稿はゴミ箱にあります。復元してから保存してください。',
              'This post is in the trash. Restore it first.',
            )
          : uiText(
              'このURLはゴミ箱にあります。復元してから保存してください。',
              'This URL is in the trash. Restore it before saving.',
            )
        : uiText('このURLは保存済みです。', 'Already saved.'),
    );
    this.id = post.id;
    this.trashed = !!post.trashedAt;
  }
}
