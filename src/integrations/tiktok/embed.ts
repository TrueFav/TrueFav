import { validEmbedUrl, type EmbedTarget } from '../embeds/contract';
import { tiktokPlayer } from './player';

export function tiktokEmbed(href: string): EmbedTarget | undefined {
  if (!validEmbedUrl(href)) return;
  const player = tiktokPlayer(href);
  if (player) return { network: 'tiktok', mode: 'frame', ...player };
}
