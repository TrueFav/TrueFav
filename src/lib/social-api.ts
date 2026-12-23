import { networkForOrigin, socialLink, type SocialNetwork } from './social';
import { hasCaptureAdapter } from '../integrations/available';
import { readBluesky } from '../integrations/bluesky/public-post';
import { readMastodon } from '../integrations/mastodon/public-post';
import { readMisskey } from '../integrations/misskey/public-post';
import type { PublicPost } from '../integrations/public-api';

export type { PublicPost };
export { verifyMastodon } from '../integrations/mastodon/public-post';
export { verifyMisskey } from '../integrations/misskey/public-post';

// 公開APIがないサイトではブラウザ上の情報だけを使う。
type Reader = (url: URL, signal: AbortSignal) => Promise<PublicPost | undefined>;
const readers = {
  bluesky: readBluesky,
  mastodon: readMastodon,
  misskey: readMisskey,
} satisfies Partial<Record<SocialNetwork, Reader>>;

export type PublicNetwork = keyof typeof readers;

export function hasPublicReader(network: SocialNetwork): network is PublicNetwork {
  return hasCaptureAdapter(network) && Object.hasOwn(readers, network);
}

// 保存・再訪のどちらでも、登録と正規URLの照合を終えてから読み取りを依頼する。
export async function readPublicPost(
  href: string,
  network: SocialNetwork,
  cancel?: AbortSignal,
): Promise<PublicPost | undefined> {
  if (!hasPublicReader(network) || cancel?.aborted) return;
  try {
    const url = new URL(href);
    if (networkForOrigin(url.origin, network) !== network) return;
    if (socialLink(url.origin, href, network) !== href) return;

    const timeout = AbortSignal.timeout(6000);
    const signal = cancel ? AbortSignal.any([cancel, timeout]) : timeout;
    return await readers[network](url, signal);
  } catch {
    // 公開 API が利用できなくても、呼び出し元はリンクだけを保存できる。
    return;
  }
}
