import { canSupplementWithEmbed } from '../../lib/card-external';
import { tiktokShortRequest } from '../../lib/short-link';
import type { Favorite } from '../../lib/types';
import { tiktokPlayer } from '../tiktok/player';
import { tiktokShortLinks } from '../tiktok/short-link';
import { xShortDestination, xShortRequest } from '../x/short-embed';

export type ShortService = 'x' | 'tiktok';
export type Redirect = (
  service: ShortService,
  url: string,
  first: boolean,
  signal?: AbortSignal,
) => Promise<string>;
export type ShortSource = NonNullable<ReturnType<typeof shortEmbedSource>>;

export function shortEmbedSource(card: Favorite) {
  if (card.kind !== 'bookmark' || !card.url || card.url.length > 8192) return;
  const x = xShortRequest(card.url);
  const url = x || tiktokShortRequest(card.url);
  if (!url || !canSupplementWithEmbed(card)) return;
  return { service: x ? ('x' as const) : ('tiktok' as const), url };
}

// 入力した通常URLでも、別サイト・プロフィール・別の短縮URLには接続しない。
export function shortEmbedDestination(service: ShortService, href: string) {
  if (!href || href.length > 8192 || /[\\\s]/.test(href)) return;
  if (service === 'x') return xShortDestination(href);
  if (!/^https:\/\/(?:(?:www|m)\.)?tiktok\.com\//.test(href)) return;
  return tiktokPlayer(href.replace('https://m.tiktok.com/', 'https://www.tiktok.com/'))?.url;
}

export async function resolveShortEmbed(
  source: ShortSource,
  redirect: Redirect,
  active: () => boolean,
  automatic?: AbortSignal,
) {
  const available = () => !automatic?.aborted && active();
  if (!available()) return;
  const { service, url } = source;
  // ブラウザに新しい権限を求められるのは手動ボタンを押した直後だけ。
  let first = !automatic;
  const step = (path: string) => {
    const result = redirect(service, path, first, automatic);
    first = false;
    return result;
  };
  if (service === 'x' && xShortRequest(url) !== url) return;
  const href = service === 'x' ? await step(url) : await tiktokShortLinks(step).resolve(url, available);
  if (available() && href) return shortEmbedDestination(service, href);
}
