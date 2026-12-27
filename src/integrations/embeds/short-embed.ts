import { canSupplementWithEmbed } from '../../lib/card-external';
import type { Favorite } from '../../lib/types';
import type { ShortService } from './contract';
import { embedPlugins } from './registry';

export type { ShortService };
export type Redirect = (
  service: ShortService,
  url: string,
  first: boolean,
  signal?: AbortSignal,
) => Promise<string>;
export type ShortSource = { service: ShortService; url: string };

export function shortPlugin(service: ShortService, plugins = embedPlugins) {
  return plugins.find(({ short }) => short?.service === service)?.short;
}

export function shortEmbedSource(card: Favorite, plugins = embedPlugins): ShortSource | undefined {
  if (card.kind !== 'bookmark' || !card.url || card.url.length > 8192) return;
  for (const { short } of plugins) {
    if (!short) continue;
    const url = short.request(card.url);
    if (url && canSupplementWithEmbed(card)) return { service: short.service, url };
  }
}

// 入力した通常URLでも、別サイト・プロフィール・別の短縮URLには接続しない。
export function shortEmbedDestination(service: ShortService, href: string, plugins = embedPlugins) {
  if (!href || href.length > 8192 || /[\\\s]/.test(href)) return;
  return shortPlugin(service, plugins)?.destination(href);
}

export async function resolveShortEmbed(
  source: ShortSource,
  redirect: Redirect,
  active: () => boolean,
  automatic?: AbortSignal,
  plugins = embedPlugins,
) {
  const available = () => !automatic?.aborted && active();
  if (!available()) return;
  const { service, url } = source;
  const plugin = shortPlugin(service, plugins);
  if (!plugin || plugin.request(url) !== url) return;
  // ブラウザに新しい権限を求められるのは手動ボタンを押した直後だけ。
  let first = !automatic;
  const step = (path: string) => {
    const result = redirect(service, path, first, automatic);
    first = false;
    return result;
  };
  const href = await plugin.resolve(url, step, available);
  if (available() && href) return shortEmbedDestination(service, href, plugins);
}
