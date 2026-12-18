import { socialLink, socialOrigins, type SocialAction } from '../../lib/social';
import type { CaptureAdapter, SocialIntent } from '../capture';

const blueskyItem = '[data-testid^="feedItem-by-"],[data-testid^="postThreadItem-by-"]';
const blueskyContent = '[data-testid="contentHider-post"],[data-testid="postText"],[data-testid="quotePost"]';

function blueskyUrl(item: Element) {
  const doc = item.ownerDocument;
  const id = item.getAttribute('data-testid') ?? '';
  const handle = id.replace(/^(feedItem|postThreadItem)-by-/, '').toLowerCase();

  // 展開された投稿だけは自身へのリンクがない。返信やフィードにページURLを代用しない。
  const expanded = id.startsWith('postThreadItem-by-') && !item.matches('[role="link"],a[href]');
  const page = expanded ? socialLink(socialOrigins.bluesky, doc.location.href) : undefined;
  const anchors = item.matches('a[href]')
    ? [item]
    : item.querySelectorAll('a[href*="/post/"]:is([aria-label],[title])');

  let url: string | undefined;
  for (const anchor of anchors) {
    if (anchor.closest(blueskyItem) !== item || anchor.closest(blueskyContent)) continue;
    const href = anchor.getAttribute('href')?.trim();
    if (!href) return;
    let link: URL;
    try {
      link = new URL(href, doc.location.href);
    } catch {
      return;
    }

    // 日時の固定リンクと同様に、反応の一覧にも aria-label がある。
    // 画面遷移中に別の投稿を保存しないよう、一覧が指す投稿もすべて照合する。
    let candidate = socialLink(socialOrigins.bluesky, link.href);
    if (!candidate && page) {
      link.pathname = link.pathname.replace(/\/(?:reposted-by|quotes|liked-by)\/?$/, '');
      if (socialLink(socialOrigins.bluesky, link.href) !== page) return;
      candidate = page;
    }
    if (!candidate || (url && url !== candidate)) return;
    url = candidate;
  }

  url ??= page;
  const actor = url?.split('/')[4];
  if (actor === handle || actor?.startsWith('did:')) return url;
}

function blueskyState(button: Element, action: SocialAction) {
  // Bluesky では指を置いただけで aria-pressed が変わる。
  // 実際の状態に合わせて変わる操作ラベルを優先する。
  const name = (button.getAttribute('aria-label') || button.getAttribute('title') || '').trim();
  if (action === 'like') {
    if (/^(?:unlike\b|いいね(?:を外す|を取り消す|を解除|済み))/i.test(name)) return true;
    if (/^(?:like\b|いいね(?:する|[（(]|$))/i.test(name)) return false;
  } else {
    if (/^(?:remove from saved posts|保存済(?:み)?投稿から削除|保存を解除)/i.test(name)) return true;
    if (/^(?:add to saved posts|保存済(?:み)?投稿[へに]追加|保存する)/i.test(name)) return false;
  }

  const checked = button.getAttribute('aria-checked');
  if (checked === 'true' || checked === 'false') return checked === 'true';
}

function blueskyTarget(target: Element): SocialIntent | undefined {
  const button = target.closest('[data-testid="likeBtn"],[data-testid="postBookmarkBtn"]');
  if (!button) return;
  const owner = () => !button.closest('[data-testid="quotePost"]') && button.closest(blueskyItem);
  const item = owner();
  if (!item) return;

  const action = button.getAttribute('data-testid') === 'likeBtn' ? 'like' : 'bookmark';
  const url = blueskyUrl(item);
  if (!url || blueskyState(button, action) === undefined) return;

  return {
    url,
    action,
    element: button,
    active: () => blueskyState(button, action) === true,
    current: () => owner() === item && blueskyUrl(item) === url,
  };
}

export const bluesky: CaptureAdapter = {
  target: blueskyTarget,
  cardSelector: blueskyItem,
};
