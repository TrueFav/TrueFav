import { mastodonStatus, socialOrigins } from '../../lib/social';
import { entry, rows } from '../feed-data';
import type { FeedAdapter, FeedItem } from '../social-feed';
import { statusText } from './public-post';

const validId = /^[1-9]\d{0,19}$/;

// Link が示すのはお気に入り・ブックマークの ID。投稿 ID からは推測できない。
function nextId(link: string | undefined, origin: string, path: string) {
  if (!link || link.length > 8192) return;
  const target = /<([^<>]+)>\s*;\s*rel\s*=\s*(?:"next"|next\b)/i.exec(link)?.[1];
  if (!target) return;
  try {
    const url = new URL(target, origin);
    const ids = url.searchParams.getAll('max_id');
    if (
      url.origin === origin &&
      !url.username &&
      !url.password &&
      url.pathname === path &&
      ids.length === 1 &&
      validId.test(ids[0])
    )
      return ids[0];
  } catch {
    // 正しい次ページを特定できなければ、既に取得した分だけ返す。
  }
}

export const mastodonFeed: FeedAdapter = {
  site: 'mastodon',
  kinds: ['likes', 'bookmarks'],
  tokenScopes: { likes: 'read:favourites', bookmarks: 'read:bookmarks' },
  defaultOrigin: socialOrigins.mastodon,
  async page({ origin, kind }, cursor, read, limit) {
    if (cursor && !validId.test(cursor)) throw new Error('Invalid Mastodon cursor');
    const path = kind === 'likes' ? '/api/v1/favourites' : '/api/v1/bookmarks';
    const { data, link } = await read(path, { limit, ...(cursor && { max_id: cursor }) });

    const items: FeedItem[] = [];
    for (const post of rows(data, limit)) {
      const account = entry(post.account);
      if (
        post.visibility !== 'public' ||
        post.reblog ||
        post.sensitive ||
        post.spoiler_text ||
        (Array.isArray(post.filtered) && post.filtered.length) ||
        account.suspended ||
        typeof post.content !== 'string' ||
        post.content.length > 300000 ||
        typeof post.id !== 'string' ||
        typeof account.acct !== 'string' ||
        account.acct.length > 253
      )
        continue;

      // 連合先の URL や HTML 内リンクは開かず、許可済みサーバーのローカル ID を使う。
      const path = '/@' + account.acct + '/' + post.id;
      const status = mastodonStatus(path);
      if (status?.account !== account.acct || status.id !== post.id) continue;
      items.push({
        id: post.id,
        url: origin + path,
        author: account.acct.includes('@') ? account.acct : account.acct + '@' + new URL(origin).hostname,
        text: statusText(post.content).slice(0, 100000),
      });
    }
    return { items, cursor: nextId(link, origin, path) };
  },
};
