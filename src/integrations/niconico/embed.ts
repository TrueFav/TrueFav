import { validEmbedUrl, type EmbedTarget } from '../embeds/contract';
import { nicoTarget } from './thumbnail';

export function niconicoEmbed(href: string): EmbedTarget | undefined {
  if (!validEmbedUrl(href)) return;
  const post = nicoTarget(href);
  if (post?.network !== 'niconico') return;
  return { network: 'niconico', url: post.url, mode: 'widget', video: true };
}
