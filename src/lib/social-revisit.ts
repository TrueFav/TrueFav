import { revisitSteps } from '../integrations/revisit';
import type { Revisit } from '../integrations/revisit/contract';
import { mastodonStatus, socialLink } from './social';
import { readPublicPost } from './social-api';
import { enabledNetwork } from './social-sites';

// 独自ドメインではURLから形式を仮判定し、実際に登録された連携先でも同じ投稿を指すか照合する。
export async function refreshSocialItem(tabId: number, url: string, signal: AbortSignal) {
  const { origin, pathname } = new URL(url);
  const hint = pathname.startsWith('/notes/') ? 'misskey' : mastodonStatus(pathname) ? 'mastodon' : undefined;
  const canonical = socialLink(origin, url, hint);
  if (!canonical || signal.aborted) return;

  const network = await enabledNetwork(origin);
  if (!network || signal.aborted || socialLink(origin, url, network) !== canonical) return;

  // 取得中にタブを移動した、または連携を解除した場合は、結果を採用しない。
  async function stillEnabled() {
    return !signal.aborted && (await enabledNetwork(origin)) === network && !signal.aborted;
  }

  async function readIfEnabled<T>(read: () => Promise<T | undefined>): Promise<T | undefined> {
    if (!(await stillEnabled())) return;
    const value = await read();
    if (value !== undefined && (await stillEnabled())) return value;
  }

  // 補完するカードが見つかって初めて描画を待つ。複数の項目でも待つのは一度で、公開APIには不要。
  let rendered: Promise<void> | undefined;
  const visit: Revisit = {
    url,
    canonical,
    network,
    signal,
    async readTab(read) {
      rendered ??= new Promise<void>((resolve) => setTimeout(resolve, 1200));
      await rendered;
      return readIfEnabled(() => read(tabId));
    },
    readPublicPost: () => readIfEnabled(() => readPublicPost(canonical, network, signal)),
  };

  for (const step of revisitSteps(network)) {
    if (signal.aborted) return;
    await step(visit);
  }
}
