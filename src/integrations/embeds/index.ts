import type { Favorite } from '../../lib/types';
import { canSupplementWithEmbed } from '../../lib/card-external';
import { resolveBlueskyEmbed } from '../bluesky/embed';
import type { EmbedTarget } from './contract';
import { embedPlugins } from './registry';
import { shortEmbedSource, type ShortSource } from './short-embed';

export const adapters = embedPlugins.map(({ match }) => match);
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

export type EmbedSurface = 'browser' | 'android-inline' | 'android-player' | 'external-only';
export type EmbedPlan =
  | { kind: 'none' }
  | { kind: 'short'; source: ShortSource }
  | { kind: 'inline'; target: EmbedTarget; openInCard: boolean }
  | { kind: 'player'; target: EmbedTarget }
  | { kind: 'external'; src: string };

// 表示方法だけを決める。転送先の確認・通信・権限の取得はこの段階では行わない。
export function planEmbed(card: Favorite, surface: EmbedSurface, plugins = embedPlugins): EmbedPlan {
  for (const plugin of plugins) {
    const target = plugin.match(card.url);
    if (!target) continue;
    if (target.mode === 'external' || !canSupplementWithEmbed(card)) return { kind: 'none' };
    if (surface === 'android-player' || surface === 'external-only') {
      if (plugin.fallback === 'external-player' && target.src && card.kind === 'bookmark')
        return { kind: 'external', src: target.src };
      if (surface === 'external-only' || plugin.fallback) return { kind: 'none' };
      return { kind: 'player', target };
    }
    const openInCard =
      plugin.openInCard === 'always' || (surface === 'android-inline' && plugin.openInCard === 'android');
    return { kind: 'inline', target, openInCard };
  }
  const source = surface !== 'external-only' && shortEmbedSource(card, plugins);
  return source ? { kind: 'short', source } : { kind: 'none' };
}

// 通常URLの判定だけを利用する呼び出し元には従来の形式で返す。
export function embedForCard(card: Favorite, matchers?: typeof adapters): EmbedTarget | undefined {
  const plan = planEmbed(
    card,
    'browser',
    matchers?.map((match) => ({ match })),
  );
  return plan.kind === 'inline' ? plan.target : undefined;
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
