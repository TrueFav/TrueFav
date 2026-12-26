import { instagramEmbed } from '../../lib/instagram';
import { validEmbedUrl, type EmbedTarget } from '../embeds/contract';

export function instagramPostEmbed(href: string): EmbedTarget | undefined {
  if (!validEmbedUrl(href)) return;
  const post = instagramEmbed(href);
  if (post) return { network: 'instagram', mode: 'frame', ...post };
}
