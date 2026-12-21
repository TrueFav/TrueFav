import { recoveryUrl } from '../lib/capture-recovery-url';
import type { CaptureService } from '../lib/social';

const item = [
  'article,[role="article"],[data-testid="tweet"],.status,.detailed-status',
  '[data-testid^="feedItem-"],[data-testid^="postThreadItem-"]',
  '[data-video-id],[data-e2e="recommend-list-item-container"]',
].join(',');

const unrelated = [
  'blockquote,aside,nav,.comment,.quote,.renote,.quoted-status,.status__quote,.status__content,[data-quote]',
  '[data-testid="quoteTweet"],[data-testid="quotedTweet"],[data-testid="quotePost"],[data-testid="card.wrapper"]',
  '[data-testid="tweetText"],[data-testid="postText"],[dir="auto"][lang],[role="link"]:not(a)',
  '[hidden],[inert],[aria-hidden="true"],[role="menu"],[role="toolbar"]',
].join(',');

// 投稿本文や引用のリンク、タイムラインを開く前のページのURLは復旧に使わない。
// クリック時と通知、再確認時の3回で同じリンクを特定できた場合だけ候補にする。
export function captureCandidate(site: CaptureService, button: Element) {
  const doc = button.ownerDocument;
  const { origin, href } = doc.location;
  const normalize = (url: string) => recoveryUrl(site, origin, url);
  if (site === 'youtube' || site === 'pixiv' || site === 'niconico' || site === 'seiga') {
    // SPAでの動画切り替え中や非表示の動画は、表示中の作品を推測しない。
    const current = normalize(href);
    if (!current || button.closest('ytd-reel-video-renderer:not([is-active]),[aria-hidden="true"]')) return;
    const canonical = doc.querySelectorAll<HTMLLinkElement>('link[rel="canonical"]');
    if (canonical.length !== 1 || normalize(canonical[0].href) !== current) return;
    const videoId = button.closest('[video-id]')?.getAttribute('video-id');
    if (site === 'youtube' && videoId && videoId !== new URL(current).searchParams.get('v')) return;
    return current;
  }
  const article = button.closest(item);
  if (!article || article.parentElement?.closest(item)) return;
  let candidate: string | undefined;
  for (const link of article.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    if (link.closest(item) !== article || link.closest(unrelated)) continue;
    const url = normalize(link.href);
    if (!url) continue;
    if (candidate && candidate !== url) return;
    // 件数リンクや本文中に貼られたURLだけでは投稿者を特定できない。
    if (
      !link.querySelector('time') &&
      !link.closest('header,[data-testid="User-Name"],.status__relative-time,.detailed-status__datetime') &&
      !link.matches('[data-testid="postTimestamp"],[data-testid="postTime"],[rel="bookmark"]')
    )
      return;
    candidate = url;
  }
  if (site === 'x' && candidate && article.hasAttribute('data-href')) {
    try {
      const expected = new URL(article.getAttribute('data-href')!, origin);
      if (normalize(expected.href) !== candidate) return;
    } catch {
      return;
    }
  }
  return candidate;
}
