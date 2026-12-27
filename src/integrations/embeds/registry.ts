import { blueskyEmbed } from '../bluesky/embed';
import { instagramPostEmbed } from '../instagram/embed';
import { mastodonEmbed } from '../mastodon/embed';
import { misskeyEmbed } from '../misskey/embed';
import { tiktokEmbed } from '../tiktok/embed';
import { tiktokShortEmbed } from '../tiktok/short-embed';
import { xEmbed } from '../x/embed';
import { xShortEmbed } from '../x/short-embed';
import { youtubeEmbed } from '../youtube/embed';
import type { EmbedPlugin } from './contract';
import { widgetAdapters } from './widgets';

// 通常の表示を外すと短縮リンクの照会や外部プレーヤーも同時に無効になる。
export const embedPlugins: readonly EmbedPlugin[] = [
  { match: xEmbed, short: xShortEmbed, openInCard: 'always' },
  ...widgetAdapters.map((match) => ({ match })),
  { match: youtubeEmbed },
  { match: blueskyEmbed },
  { match: misskeyEmbed },
  { match: mastodonEmbed },
  { match: tiktokEmbed, short: tiktokShortEmbed, openInCard: 'android', fallback: 'external-player' },
  { match: instagramPostEmbed, openInCard: 'android', fallback: 'original' },
];
