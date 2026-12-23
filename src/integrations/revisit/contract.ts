import type { PublicPost } from '../public-api';
import type { SocialNetwork } from '../../lib/social';

// url は開いているURL、canonical は同じ投稿の保存用URL。
// どちらも本体が連携先と照合済み。タブ・公開APIの読み取りは許可を再確認する窓口を通す。
export interface Revisit {
  readonly url: string;
  readonly canonical: string;
  readonly network: SocialNetwork;
  readonly signal: AbortSignal;
  readTab<T>(read: (tabId: number) => Promise<T | undefined>): Promise<T | undefined>;
  readPublicPost(): Promise<PublicPost | undefined>;
}

export type RevisitStep = (visit: Revisit) => Promise<void>;
