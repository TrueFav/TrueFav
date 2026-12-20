import { blocked, label } from '../../content/social-controls';
import { socialLink, socialOrigins } from '../../lib/social';
import type { CaptureAdapter, SocialIntent } from '../capture';

const namedItem = '[data-testid^="feedItem-by-"],[data-testid^="postThreadItem-by-"]';
const blueskyItem = namedItem + ',article,[role="article"]';
const quote = '[data-testid="quotePost"],[data-testid="quoted-post"],blockquote';
const blueskyContent = quote + ',[data-testid="contentHider-post"],[data-testid="postText"]';

function blueskyUrl(item: Element) {
  const doc = item.ownerDocument;
  const id = item.getAttribute('data-testid') ?? '';
  const handle = item.matches(namedItem)
    ? id.replace(/^(feedItem|postThreadItem)-by-/, '').toLowerCase()
    : undefined;

  // 展開された投稿だけは自身へのリンクがない。返信やフィードにページURLを代用しない。
  const expanded = id.startsWith('postThreadItem-by-') && !item.matches('[role="link"],a[href]');
  const page = expanded ? socialLink(socialOrigins.bluesky, doc.location.href) : undefined;
  const anchors = item.matches('a[href]') ? [item] : item.querySelectorAll('a[href*="/post/"]');

  let url: string | undefined;
  for (const anchor of anchors) {
    if (anchor.closest(blueskyItem) !== item || anchor.closest(blueskyContent)) continue;
    // 投稿者を示す属性が消えた場合、日時または固定リンクの明示がないリンクは使わない。
    if (
      anchor !== item &&
      !anchor.matches('a[rel~="bookmark"]') &&
      !anchor.querySelector('time') &&
      !(handle && anchor.matches('[aria-label],[title]'))
    )
      continue;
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
    if (!candidate || (url && url !== candidate) || (page && page !== candidate)) return;
    url = candidate;
  }

  url ??= page;
  const actor = url?.split('/')[4];
  if (handle === undefined || actor === handle || actor?.startsWith('did:')) return url;
}

function blueskyControl(button: Element): { action: 'like' | 'bookmark'; active: boolean } | undefined {
  const id = button.getAttribute('data-testid');
  const action = id === 'likeBtn' ? 'like' : id === 'postBookmarkBtn' ? 'bookmark' : undefined;
  // Bluesky では指を置いただけで aria-pressed が変わる。
  // テスト用の属性が変わっても、件数を除いた操作名で判定する。別の操作を示す属性とは併用しない。
  const name = label(button).replace(/\s*[（(][\d,.]+[万kKmM]?(?:件のいいね|\s+likes?)?[）)]$/i, '');
  const like = /^(?:(?:un)?like\b(?: this post)?|いいね(?:する|[（(]|を外す|を取り消す|を解除|済み|$))/i.exec(
    name,
  );
  if (like && (action || like[0] === name)) {
    if (action === 'bookmark') return;
    return { action: 'like' as const, active: /^(?:unlike|いいね(?:を|済み))/i.test(name) };
  }
  const save =
    /^(?:(?:add to|remove from) saved posts|保存済み?投稿(?:から削除|[へに]追加)|保存する|保存を解除)/i.exec(
      name,
    );
  if (save && (action || save[0] === name)) {
    if (action === 'like') return;
    return {
      action: 'bookmark' as const,
      active: /^(?:remove from|保存済み?投稿から削除|保存を解除)/i.test(name),
    };
  }

  const checked = button.getAttribute('aria-checked');
  if (action && (checked === 'true' || checked === 'false')) return { action, active: checked === 'true' };
}

function blueskyTarget(target: Element): SocialIntent | undefined {
  const button = target.closest(
    '[data-testid="likeBtn"],[data-testid="postBookmarkBtn"],button,[role="button"]',
  );
  if (!button || button.closest(blocked)) return;
  const action = blueskyControl(button)?.action;
  if (!action) return;
  const owner = () => !button.closest(quote + ',[data-testid="postText"]') && button.closest(blueskyItem);
  const item = owner();
  if (!item) return;

  const url = blueskyUrl(item);
  if (!url) return;

  return {
    url,
    action,
    element: button,
    followReplacement: true,
    active: () => blueskyControl(button)?.active === true,
    current: () => owner() === item && blueskyControl(button)?.action === action && blueskyUrl(item) === url,
  };
}

export const bluesky: CaptureAdapter = {
  target: blueskyTarget,
  cardSelector: blueskyItem,
};
