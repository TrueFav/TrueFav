import { uiText } from '../../lib/i18n';
import { isPixivWorkBookmark } from '../../lib/pixiv';
import { clipPost, networkForOrigin, socialLink, youtubeVideoId, type SocialNetwork } from '../../lib/social';
import { instagram } from '../instagram/presentation';
import { tiktok } from '../tiktok/presentation';
import { pixiv } from '../pixiv/presentation';
import type { SitePresentation } from './contract';
import { niconico, seiga, youtube } from './video';

type Registry = Partial<Record<SocialNetwork, SitePresentation>>;

// 自動保存とは別に選べる、一覧・編集画面の追加表示。登録を外しても保存済みデータは共通画面で読める。
const sites: Registry = {
  instagram,
  tiktok,
  pixiv,
  niconico,
  seiga,
  youtube,
  reddit: { authorHint: () => uiText('表示名または u/ユーザー名', 'Display name or u/username') },
};

export function presentationFor(url: string, registry: Registry = sites): SitePresentation | undefined {
  if (!url) return;
  // 手動保存では短縮URLやモバイル向けの別ドメインも使える。
  if (isPixivWorkBookmark({ url })) return registry.pixiv;
  if (youtubeVideoId(url)) return registry.youtube;
  const clip = clipPost(url);
  if (clip) return registry[clip.network];

  // それ以外のサービスは保存形式の判定を共用し、一覧ページなどでは表示しない。
  const origin = new URL(url).origin;
  const network = networkForOrigin(origin);
  if (network && registry[network] && socialLink(origin, url)) return registry[network];
}
