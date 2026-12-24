import type { Profile } from './profiles';
import type { Favorite } from './types';
import type { PinState } from './pins';

// 端末単位の .data 1ファイルに対する制限。クラウドの空き容量やブラウザの使用量とは異なる。
export const profileSyncLimit = 64 * 1024 * 1024;
export function profileUsageLevel(bytes: number) {
  if (bytes > profileSyncLimit) return 'over';
  if (bytes >= profileSyncLimit * 0.8) return 'near';
  return 'normal';
}

export function profileSnapshot(p: Profile, posts: Favorite[], articles: unknown[], pins?: PinState) {
  return {
    format: 1 as const,
    id: p.descriptor.id,
    writer: p.writer,
    posts,
    articles,
    ...(pins && (pins.cards.length || pins.tags.length) ? { pins } : {}),
  };
}

// 一覧を表示するために再暗号化したりクラウドに送信したりしない。
// sealProfile の形式は 1.<12バイトのIV>.<本文と16バイトの認証タグ>。各部分をBase64化する。
export function profileSyncBytes(p: Profile, bytes: number) {
  return p.descriptor.lock ? '1..'.length + 16 + Math.ceil((bytes + 16) / 3) * 4 : bytes;
}
