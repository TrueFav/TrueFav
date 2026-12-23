import type { SocialNetwork } from '../../lib/social';
import { revisitNico } from '../niconico/revisit';
import { revisitPixiv } from '../pixiv/revisit';
import type { RevisitStep } from './contract';
import { revisitPublication, revisitSocialPost } from './post';
import { revisitVideoThumbnail } from './video';

// 保存済みの投稿を開き直したときだけ使う。前の処理が補った項目を次の処理で再取得しない。
// ニコニコは投稿者と日付を一度に読むため、共通の日付取得を重ねない。
const steps: Partial<Record<SocialNetwork, readonly RevisitStep[]>> = {
  youtube: [revisitVideoThumbnail, revisitPublication],
  niconico: [revisitVideoThumbnail, revisitNico],
  seiga: [revisitNico],
  pixiv: [revisitPixiv, revisitPublication],
  misskey: [revisitSocialPost, revisitPublication],
  mastodon: [revisitSocialPost, revisitPublication],
};

// 未指定の連携先は従来どおり日付のみ。再訪時に何も読まない場合は [] を登録する。
export function revisitSteps(network: SocialNetwork): readonly RevisitStep[] {
  return steps[network] ?? [revisitPublication];
}
