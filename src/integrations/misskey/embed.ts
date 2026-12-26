import { socialLink, socialOrigins } from '../../lib/social';
import { validEmbedUrl, type EmbedTarget } from '../embeds/contract';

export function misskeyEmbed(href: string): EmbedTarget | undefined {
  const origin = socialOrigins.misskey;
  const url = validEmbedUrl(href) && socialLink(origin, href);
  if (!url) return;
  // ノートIDはサーバー内でのみ有効。他のサーバーのIDをmisskey.ioに送らない。
  return { network: 'misskey', url, mode: 'frame', src: origin + '/embed' + new URL(url).pathname };
}
