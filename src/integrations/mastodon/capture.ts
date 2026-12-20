import { mastodonStatus, socialLink, type SocialAction } from '../../lib/social';
import { blocked, buttonName, buttons, toggled } from '../../content/social-controls';
import type { CaptureAdapter, SocialIntent } from '../capture';

const statusCard = '.status,.detailed-status,[role="article"],article';
const unrelated = '.status__content,.quoted-status,.status__quote,.notification__message,blockquote';

function mastodonUrl(button: Element) {
  const { origin, href } = button.ownerDocument.location;
  if (button.closest(unrelated)) return;
  const card = button.closest(statusCard);
  if (!card)
    return button.closest('.detailed-status__action-bar') ? socialLink(origin, href, 'mastodon') : undefined;

  // 固定リンクのクラス・時刻要素・rel のどれかが残れば使える。引用や別の投稿は含めない。
  let url: string | undefined;
  for (const anchor of card.querySelectorAll<HTMLAnchorElement>('a[href*="/@"]')) {
    if (anchor.closest(statusCard) !== card || anchor.closest(unrelated)) continue;
    if (
      !anchor.matches('.status__relative-time,.detailed-status__datetime,[rel~="bookmark"]') &&
      !anchor.querySelector('time')
    )
      continue;
    const candidate = statusLink(card, anchor, origin);
    if (!candidate || (url && url !== candidate)) return;
    url = candidate;
  }
  return url ?? (card.matches('.detailed-status') ? socialLink(origin, href, 'mastodon') : undefined);
}

function statusLink(card: Element, anchor: HTMLAnchorElement, origin: string) {
  const direct = socialLink(origin, anchor.href, 'mastodon');
  if (direct) {
    const id = card.getAttribute('data-id');
    if (id && !card.closest('.status__wrapper--boost') && mastodonStatus(anchor.pathname)?.id !== id) return;
    return direct;
  }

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
    anchor.username ||
    anchor.password ||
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
  if (!button.matches('[aria-pressed],[aria-checked]')) return;
  const footer = button.closest('footer');
  if (!footer || !footer.closest('article[data-id],[role="article"][data-id]')) return;

  // 件数と操作名が別々の要素でも、全て同じフッター内で操作名が一つなら判定できる。
  const ids = button.getAttribute('aria-labelledby')?.trim();
  const labels = ids ? ids.split(/\s+/).map((id) => button.ownerDocument.getElementById(id)) : [button];
  let name = '';
  for (const label of labels) {
    if (
      !label ||
      label.closest('footer') !== footer ||
      label.closest(statusCard) !== button.closest(statusCard)
    )
      return;
    const text = buttonName(label);
    if (!text) continue;
    if (name) return;
    name = text;
  }
  if (/^(?:いいね(?:を取り消す|を外す)?|(?:un)?like)$/i.test(name)) return 'like';
  if (/^(?:投稿を保存|保存を解除|save post|unsave post)$/i.test(name)) return 'bookmark';
}

function mastodonAction(button: Element): SocialAction | undefined {
  const label = buttonName(button);
  const like =
    /^(?:un)?favou?rite(?:d)?$|^お気に入り(?:に追加|登録|済み|を解除|から削除)?$/i.test(label) ||
    button.matches('.status__action-bar__favourite,.detailed-status__button-favourite');
  const save =
    /^(?:remove |un)?bookmark(?:ed)?$|^ブックマーク(?:に追加|する|済み|を解除|から削除)?$/i.test(label) ||
    button.matches('.status__action-bar__bookmark,.detailed-status__button-bookmark');
  const footer = footerAction(button);
  if ((like || footer === 'like') && (save || footer === 'bookmark')) return;
  return like ? 'like' : save ? 'bookmark' : footer;
}

function mastodonTarget(target: Element): SocialIntent | undefined {
  const button = target.closest(buttons);
  if (!button || button.closest(blocked)) return;
  const action = mastodonAction(button);
  if (!action) return;

  const url = mastodonUrl(button);
  if (!url) return;

  return {
    url,
    action,
    element: button,
    followReplacement: true,
    current: () => mastodonAction(button) === action && mastodonUrl(button) === url,
    active: () =>
      toggled(button) ??
      /^(?:un|remove )|済み|解除|削除|(?:bookmark|favou?rite)(?:d|ed)$/i.test(buttonName(button)),
  };
}

export const mastodon: CaptureAdapter = {
  target: mastodonTarget,
  cardSelector: statusCard,
};
