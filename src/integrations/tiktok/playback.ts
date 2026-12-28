import { createPlayerQueue } from '../../lib/player-load-queue';
import type { PlayerPolicy } from '../embeds/contract';
import { tiktokPlayerEvent } from './player';
import { tiktokStatusText } from './player-text';

// 一覧、詳細、手動のプレーヤーで一つの順番待ちを使う。時間はTrueFav側の目安。
export const tiktokPlayback: PlayerPolicy = {
  network: 'tiktok',
  queue: createPlayerQueue({ idleMs: 400, failureLimit: 2, pauseMs: 60_000, maxPending: 2 }),
  timeoutMs: 15_000,
  settleMs: 1_500,
  reuseInDetail: true,
  affectsService: (issue) => issue === 'network' || issue === 'timeout',
  event: tiktokPlayerEvent,
  text: tiktokStatusText,
};
