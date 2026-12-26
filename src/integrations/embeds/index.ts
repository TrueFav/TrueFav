import type { Favorite } from '../../lib/types';
import { canSupplementWithEmbed } from '../../lib/card-external';
import { blueskyEmbed, resolveBlueskyEmbed } from '../bluesky/embed';
import { instagramPostEmbed } from '../instagram/embed';
import { mastodonEmbed } from '../mastodon/embed';
import { misskeyEmbed } from '../misskey/embed';
import { tiktokEmbed } from '../tiktok/embed';
import { xEmbed } from '../x/embed';
import { youtubeEmbed } from '../youtube/embed';
import type { EmbedTarget } from './contract';
import { widgetAdapters } from './widgets';

export const adapters = [
  xEmbed,
  ...widgetAdapters,
  youtubeEmbed,
  blueskyEmbed,
  misskeyEmbed,
  mastodonEmbed,
  tiktokEmbed,
  instagramPostEmbed,
];
export const networkNames = {
  x: 'X',
  youtube: 'YouTube',
  niconico: 'ニコニコ動画',
  threads: 'Threads',
  reddit: 'Reddit',
  bluesky: 'Bluesky',
  misskey: 'misskey.io',
  mastodon: 'mastodon.social',
  tiktok: 'TikTok',
  instagram: 'Instagram',
} as const satisfies Record<EmbedTarget['network'], string>;

// 一覧を組み立てる間は通信しない。連携を外しても保存済みの本文や元リンクには影響しない。
export function embedForCard(card: Favorite, plugins = adapters): EmbedTarget | undefined {
  for (const match of plugins) {
    const target = match(card.url);
    if (target) return target.mode === 'external' || !canSupplementWithEmbed(card) ? undefined : target;
  }
}

// 外部通信を伴うハンドルの解決は表示操作か、本人が有効にした自動表示のときに限る。
export async function resolveEmbed(
  target: EmbedTarget,
  surface: 'web' | 'extension' | 'android',
  signal: AbortSignal,
) {
  if (signal.aborted) return;
  if (target.network === 'bluesky' && !target.src) {
    const resolved = await resolveBlueskyEmbed(target.url, signal);
    return signal.aborted ? undefined : resolved;
  }
  if (target.network === 'youtube' && surface !== 'web') {
    return {
      ...target,
      src: target.src?.replace('https://www.youtube-nocookie.com/', 'https://www.youtube.com/'),
    };
  }
  return target;
}
