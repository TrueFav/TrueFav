import { mastodonStatus, socialLink, socialOrigins } from '../../lib/social';
import { validEmbedUrl, type EmbedTarget } from '../embeds/contract';

export function mastodonEmbed(href: string): EmbedTarget | undefined {
  const url = validEmbedUrl(href) && socialLink(socialOrigins.mastodon, href);
  if (!url) return;
  // 連合先の投稿は転載元のURLが分からない。投稿者名から別の接続先を推測しない。
  const status = mastodonStatus(new URL(url).pathname);
  if (!status || status.account.length > 64 || status.account.includes('@')) return;
  return { network: 'mastodon', url, mode: 'frame', src: url + '/embed' };
}
