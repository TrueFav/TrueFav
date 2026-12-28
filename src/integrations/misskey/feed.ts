import { socialOrigins } from '../../lib/social';
import { entry, rows } from '../feed-data';
import { field } from '../public-api';
import type { FeedAdapter, FeedItem } from '../social-feed';

function validId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

export const misskeyFeed: FeedAdapter = {
  site: 'misskey',
  kinds: ['likes', 'bookmarks'],
  tokenScopes: { likes: 'read:account', bookmarks: 'read:favorites' },
  defaultOrigin: socialOrigins.misskey,
  async page({ origin, kind }, cursor, read, limit) {
    if (cursor && !validId(cursor)) throw new Error('Invalid Misskey cursor');
    const reactions = kind === 'likes';
    const params: Record<string, string | number> = { limit };
    if (cursor) params.untilId = cursor;
    if (reactions) {
      const userId = entry((await read('/api/i')).data).id;
      if (!validId(userId)) throw new Error('Invalid Misskey account');
      params.userId = userId;
    }

    const { data } = await read(reactions ? '/api/users/reactions' : '/api/i/favorites', params);
    const page = rows(data, limit);
    const items: FeedItem[] = [];
    for (const row of page) {
      const note = entry(row.note);
      const user = entry(note.user);
      if (
        !validId(note.id) ||
        !validId(row.id) ||
        (reactions && entry(row.user).id !== params.userId) ||
        note.visibility !== 'public' ||
        note.isHidden ||
        note.localOnly ||
        note.cw ||
        note.deletedAt ||
        user.isSuspended ||
        !validId(user.username) ||
        (Array.isArray(note.files) && note.files.some((file) => file?.isSensitive))
      )
        continue;

      const host = field(user.host, 253) || new URL(origin).hostname;
      if (!/^[a-z0-9.-]+$/i.test(host)) continue;
      items.push({
        id: note.id,
        url: origin + '/notes/' + note.id,
        author: user.username + '@' + host,
        text: field(note.text, 100000),
      });
    }

    // 非公開ノートが末尾にあっても、絞り込む前の履歴 ID で次へ進む。
    const last = page.at(-1)?.id;
    return { items, cursor: validId(last) && (reactions || page.length === limit) ? last : undefined };
  },
};
