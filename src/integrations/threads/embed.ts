import { clipPost } from '../../lib/social';
import { validEmbedUrl, type EmbedTarget } from '../embeds/contract';

export function threadsEmbed(href: string): EmbedTarget | undefined {
  if (!validEmbedUrl(href)) return;
  const post = clipPost(href);
  if (post?.network !== 'threads') return;
  return { network: 'threads', url: post.url, mode: 'widget' };
}
