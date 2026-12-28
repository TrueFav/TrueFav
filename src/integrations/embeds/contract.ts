import type { createPlayerQueue } from '../../lib/player-load-queue';

export type EmbedTarget = {
  network:
    | 'x'
    | 'youtube'
    | 'niconico'
    | 'threads'
    | 'reddit'
    | 'bluesky'
    | 'misskey'
    | 'mastodon'
    | 'tiktok'
    | 'instagram';
  url: string;
  mode: 'frame' | 'widget' | 'external';
  src?: string;
  video?: boolean;
};

export type ShortService = 'x' | 'tiktok';

export type PlayerIssue = 'invalid' | 'network' | 'playback' | 'unknown';
export type PlayerState = 'ready' | 'playing' | 'inactive' | PlayerIssue;
export interface PlayerPolicy {
  network: EmbedTarget['network'];
  queue: ReturnType<typeof createPlayerQueue>;
  timeoutMs: number;
  settleMs: number;
  reuseInDetail?: boolean;
  // 投稿固有の失敗は、ほかの投稿への接続を止める判断から除く。
  affectsService(issue: PlayerIssue | 'timeout'): boolean;
  event(message: MessageEvent, source: Window | null): PlayerState | undefined;
  text(key: PlayerIssue | 'timeout' | 'paused' | 'retry' | 'waiting' | 'unconfirmed'): string;
}

// 転送先の確認だけが通信を伴う。1回ごとの権限確認と通信は端末側で行う。
export interface ShortEmbedPlugin {
  service: ShortService;
  readonly reuseMs?: number;
  hosts: readonly string[];
  example: string;
  request(href: string): string | undefined;
  destination(href: string): string | undefined;
  resolve(
    url: string,
    redirect: (url: string) => Promise<string>,
    active: () => boolean,
  ): Promise<string | undefined>;
}

export interface EmbedPlugin {
  match(href: string): EmbedTarget | undefined;
  player?: PlayerPolicy;
  short?: ShortEmbedPlugin;
  // 指定しない場合、手動操作では専用画面を開く。
  openInCard?: 'always' | 'android';
  // 専用画面にも対応していないサービスの代替動作。
  fallback?: 'original' | 'external-player';
}

export function validEmbedUrl(href: string): boolean {
  if (!/^https:\/\/[^/@?#\\:\s]+\/[^\u0000-\u0020\u007f\\]*$/i.test(href) || href.length > 4096) return false;
  try {
    const url = new URL(href);
    return Boolean(
      url.hostname &&
      !url.username &&
      !url.password &&
      !url.port &&
      !/\/(?:\.|%2e){1,2}(?:\/|$)/i.test(href.split(/[?#]/, 1)[0]),
    );
  } catch {
    return false;
  }
}
