import { checkTarget } from '../lib/link-check';
import { instanceOrigin } from '../lib/social';
import { checkCursor } from './feed-data';
import { blueskyFeed } from './bluesky/feed';
import { mastodonFeed } from './mastodon/feed';
import { misskeyFeed } from './misskey/feed';
import { youtubeFeed } from './youtube/feed';

export type FeedSite = 'bluesky' | 'mastodon' | 'misskey' | 'youtube';
export type FeedKind = 'likes' | 'bookmarks' | 'playlist';

export interface FeedSource {
  site: FeedSite;
  origin: string;
  kind: FeedKind;
  playlist?: string;
}

export interface FeedItem {
  id: string;
  url: string;
  author?: string;
  text?: string;
  title?: string;
  image?: string;
}

export type FeedTransport = (r: {
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
}) => Promise<{ status: number; body: string; link?: string }>;

interface FeedPage {
  items: FeedItem[];
  cursor?: string;
}

export interface FeedPlugin {
  site: FeedSite;
  kinds: readonly FeedKind[];
  defaultOrigin: string;
  read(source: FeedSource, token: string, cursor: string | undefined, send: FeedTransport): Promise<FeedPage>;
}

// 各連携には検証済みの接続先に限定した読み取り処理を渡す。認証情報は渡さない。
export interface FeedAdapter extends Omit<FeedPlugin, 'read'> {
  page(
    source: FeedSource,
    cursor: string | undefined,
    read: (
      path: string,
      params?: Record<string, string | number>,
    ) => Promise<{ data: unknown; link?: string }>,
    limit: number,
  ): Promise<FeedPage>;
}

export class FeedHttpError extends Error {
  constructor(readonly status: number) {
    super('Feed HTTP ' + status);
  }
}

export function validateSource(input: FeedSource): FeedSource {
  const { site, kind } = input;
  const plugin = feeds.find((value) => value.site === site);
  if (!plugin?.kinds.includes(kind)) throw new Error('Unsupported feed');

  const origin =
    site === 'mastodon' || site === 'misskey'
      ? instanceOrigin(input.origin, site)
      : input.origin.trim().toLowerCase().replace(/\/$/, '');
  if (
    !origin ||
    !checkTarget(origin) ||
    (site !== 'mastodon' && site !== 'misskey' && origin !== plugin.defaultOrigin)
  )
    throw new Error('Invalid feed origin');

  if (kind !== 'playlist') return { site, origin, kind };
  const playlist = input.playlist?.trim();
  if (!playlist || !/^[A-Za-z0-9_-]{10,128}$/.test(playlist)) throw new Error('Invalid playlist');
  return { site, origin, kind, playlist };
}

function pluginFor({ site, kinds, defaultOrigin, page }: FeedAdapter): FeedPlugin {
  return {
    site,
    kinds,
    defaultOrigin,
    async read(input, token, cursor, send) {
      const source = validateSource(input);
      if (
        site !== source.site ||
        typeof token !== 'string' ||
        !/^[A-Za-z0-9._~+\/-]{1,8192}={0,2}$/.test(token)
      )
        throw new Error('Invalid feed credentials');
      checkCursor(cursor);

      const result = await page(
        source,
        cursor,
        async (path, params = {}) => {
          if (!/^\/[a-zA-Z0-9./_-]+$/.test(path)) throw new Error('Invalid feed path');
          const endpoint = new URL(path, source.origin);
          if (endpoint.origin !== source.origin) throw new Error('Invalid feed origin');

          // Misskey は読み取りも POST。認証情報を URL やエラー文に含めない。
          const misskey = site === 'misskey';
          if (!misskey) {
            for (const [key, value] of Object.entries(params)) endpoint.searchParams.set(key, String(value));
          }
          const response = await send(
            misskey
              ? {
                  url: endpoint.href,
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ ...params, i: token }),
                }
              : { url: endpoint.href, method: 'GET', headers: { Authorization: 'Bearer ' + token } },
          );
          if (response.status !== 200) throw new FeedHttpError(response.status);
          if (response.body.length > 4_000_000) throw new Error('Feed response too large');
          try {
            return { data: JSON.parse(response.body), link: response.link };
          } catch {
            throw new Error('Invalid feed response');
          }
        },
        40,
      );
      checkCursor(result.cursor);
      if (cursor && result.cursor === cursor) throw new Error('Repeated feed cursor');
      return result;
    },
  };
}

export const feeds: readonly FeedPlugin[] = [blueskyFeed, mastodonFeed, misskeyFeed, youtubeFeed].map(
  pluginFor,
);
