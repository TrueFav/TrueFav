import { mastodonStatus, socialLink, type SocialAction } from '../../lib/social';
import { blocked, buttonName, buttons, toggled } from '../../content/social-controls';
import type { CaptureAdapter, SocialIntent } from '../capture';

const statusCard = '.status,.detailed-status,[data-id][role="article"],article[data-id]';

function mastodonUrl(button: Element) {
  const { origin, href } = button.ownerDocument.location;
  const card = button.closest(statusCard);
  if (!card)
    return button.closest('.detailed-status__action-bar') ? socialLink(origin, href, 'mastodon') : undefined;

  const anchor = card.querySelector<HTMLAnchorElement>(
    'a.status__relative-time,a.detailed-status__datetime,a[href*="/@"]:has(time)',
  );
  if (!anchor) return card.matches('.detailed-status') ? socialLink(origin, href, 'mastodon') : undefined;
  const direct = socialLink(origin, anchor.href, 'mastodon');
  if (direct) return direct;

  // 連合先のリンクは別の ID を使う。カードにローカル ID があるときだけ、
  // 利用者が連携を許可した手元のサーバーに問い合わせる。
  const remote = mastodonStatus(anchor.pathname);
  const localId =
    card.getAttribute('data-id') ??
    card.closest('article[data-id],.status__wrapper[data-id]')?.getAttribute('data-id');
  if (
    !remote ||
    remote.account.includes('@') ||
    anchor.protocol !== 'https:' ||
    anchor.origin === origin ||
    !localId ||
    !/^[1-9]\d{0,19}$/.test(localId) ||
    card.closest('.status__wrapper--boost')
  )
    return;

  return socialLink(
    origin,
    origin + '/@' + remote.account + '@' + anchor.hostname + '/' + localId,
    'mastodon',
  );
}

// 件数だけがボタンに入り、操作名は別の要素にある表示に対応する。
// 返信や引用の操作名を拾わないよう、同じ投稿のフッターだけで照合する。
function footerAction(button: Element): SocialAction | undefined {
  if (!button.hasAttribute('aria-pressed')) return;
  const footer = button.closest('footer');
  if (!footer || !footer.closest('article[data-id]')) return;
  const id = button.getAttribute('aria-labelledby');
  const label = id ? button.ownerDocument.getElementById(id) : button;
  if (!label || label.closest('footer') !== footer) return;

  const name = buttonName(label);
  if (/^(?:いいね|like)$/i.test(name)) return 'like';
  if (/^(?:投稿を保存|save post)$/i.test(name)) return 'bookmark';
}

function mastodonTarget(target: Element): SocialIntent | undefined {
  const button = target.closest(buttons);
  if (
    !button ||
    button.closest(blocked + ',.status__content,.quoted-status,.status__quote,.notification__message')
  )
    return;

  const label = buttonName(button);
  let action: SocialAction | undefined;
  if (
    /^(?:un)?favou?rite(?:d)?$|^お気に入り(?:に追加|登録|済み|を解除|から削除)?$/i.test(label) ||
    button.matches('.status__action-bar__favourite,.detailed-status__button-favourite')
  )
    action = 'like';
  else if (
    /^(?:remove |un)?bookmark(?:ed)?$|^ブックマーク(?:に追加|する|済み|を解除|から削除)?$/i.test(label) ||
    button.matches('.status__action-bar__bookmark,.detailed-status__button-bookmark')
  )
    action = 'bookmark';
  else action = footerAction(button);
  if (!action) return;

  const url = mastodonUrl(button);
  if (!url) return;

  return {
    url,
    action,
    element: button,
    current: () => mastodonUrl(button) === url,
    active: () =>
      toggled(button) ??
      /^(?:un|remove )|済み|解除|削除|(?:bookmark|favou?rite)(?:d|ed)$/i.test(buttonName(button)),
  };
}

export const mastodon: CaptureAdapter = {
  target: mastodonTarget,
  cardSelector: statusCard,
};
