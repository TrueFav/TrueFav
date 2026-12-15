import { socialLink, socialOrigins, type SocialAction } from '../../lib/social';
import type { CaptureAdapter, SocialIntent } from '../capture';

const blueskyItem = '[data-testid^="feedItem-by-"],[data-testid^="postThreadItem-by-"]';
const blueskyContent = '[data-testid="contentHider-post"],[data-testid="postText"],[data-testid="quotePost"]';

function blueskyUrl(item: Element) {
  const doc = item.ownerDocument;
  const id = item.getAttribute('data-testid') ?? '';
  const handle = id.replace(/^(feedItem|postThreadItem)-by-/, '').toLowerCase();

  // カード全体に href がない場合は、日時部分にある固定リンクを探す。
  // 日付には aria-label しか付かないことがある。
  const anchor = item.matches('a[href]')
    ? item
    : Array.from(item.querySelectorAll('a[href*="/post/"]:is([aria-label],[title])')).find(
        (a) => a.closest(blueskyItem) === item && !a.closest(blueskyContent),
      );
  const href = anchor?.getAttribute('href');

  let link: string | undefined;
  if (href) {
    try {
      link = new URL(href, doc.location.href).href;
    } catch {
      return;
    }
  } else if (id.startsWith('postThreadItem-by-') && !item.matches('[role="link"]')) {
    // 展開された投稿だけは自身へのリンクがない。
    link = doc.location.href;
  }
  if (!link) return;

  const url = socialLink(socialOrigins.bluesky, link);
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
  const item = button?.closest(blueskyItem);
  if (!button || !item) return;

  const action = button.getAttribute('data-testid') === 'likeBtn' ? 'like' : 'bookmark';
  const url = blueskyUrl(item);
  if (!url || blueskyState(button, action) === undefined) return;

  return {
    url,
    action,
    element: button,
    active: () => blueskyState(button, action) === true,
    current: () => button.closest(blueskyItem) === item && blueskyUrl(item) === url,
  };
}

export const bluesky: CaptureAdapter = {
  target: blueskyTarget,
  cardSelector: blueskyItem,
};
