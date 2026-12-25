import { blueskyDid, blueskyPost, socialOrigins } from '../../lib/social';
import { checkCursor, entry, rows } from '../feed-data';
import { field } from '../public-api';
import type { FeedAdapter, FeedItem } from '../social-feed';
import { hiddenFromVisitors } from './public-post';

function restricted(labels: unknown) {
  return (
    hiddenFromVisitors(labels) ||
    (Array.isArray(labels) &&
      labels.some(
        (label) =>
          label?.neg !== true &&
          ['!hide', '!warn', 'porn', 'sexual', 'graphic-media', 'nudity'].includes(label?.val),
      ))
  );
}

export const blueskyFeed: FeedAdapter = {
  site: 'bluesky',
  kinds: ['likes', 'bookmarks'],
  defaultOrigin: 'https://bsky.social',
  async page({ kind }, cursor, read, limit) {
    const likes = kind === 'likes';
    const params: Record<string, string | number> = { limit };
    if (cursor) params.cursor = cursor;
    if (likes) {
      // 他人の DID を指定できないように、接続中の本人をサーバーに確認する。
      const session = await read('/xrpc/com.atproto.server.getSession');
      const did = entry(session.data).did;
      if (typeof did !== 'string' || did.length > 253 || !blueskyDid.test(did))
        throw new Error('Invalid session');
      params.actor = did;
    }

    const path = likes ? '/xrpc/app.bsky.feed.getActorLikes' : '/xrpc/app.bsky.bookmark.getBookmarks';
    const data = entry((await read(path, params)).data);
    const items: FeedItem[] = [];
    for (const row of rows(likes ? data.feed : data.bookmarks, limit)) {
      const post = entry(likes ? row.post : row.item);
      const author = entry(post.author);
      const record = entry(post.record);
      const viewer = entry(author.viewer);
      if (
        typeof post.uri !== 'string' ||
        (!likes && entry(row.subject).uri !== post.uri) ||
        post.blocked ||
        post.notFound ||
        record.$type !== 'app.bsky.feed.post' ||
        viewer.blocking ||
        viewer.blockedBy ||
        viewer.muted ||
        restricted(post.labels) ||
        restricted(author.labels) ||
        restricted(entry(record.labels).values)
      )
        continue;

      const parts = /^at:\/\/([^/]{1,253})\/app\.bsky\.feed\.post\/([a-zA-Z0-9._:~-]{1,512})$/.exec(post.uri);
      if (!parts || parts[1] !== author.did || !blueskyDid.test(parts[1]) || /^\.{1,2}$/.test(parts[2]))
        continue;
      const handle = field(author.handle, 253).toLowerCase();
      const actor =
        handle !== 'handle.invalid' &&
        blueskyPost('/profile/' + handle + '/post/' + parts[2])?.actor === handle
          ? handle
          : parts[1];
      items.push({
        id: post.uri,
        url: socialOrigins.bluesky + '/profile/' + actor + '/post/' + parts[2],
        author: actor,
        text: field(record.text, 100000),
      });
    }
    return { items, cursor: checkCursor(data.cursor) };
  },
};
