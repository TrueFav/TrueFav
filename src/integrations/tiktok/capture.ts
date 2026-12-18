import { socialLink, socialOrigins, type SocialAction } from '../../lib/social';
import type { CaptureAdapter, SocialIntent } from '../capture';

const item = 'article,[role="article"],[data-e2e="recommend-list-item-container"],[data-testid="reel-item"]';
const comments =
  '[data-e2e*="comment" i],[data-testid*="comment" i],[data-comment-id],[aria-label="Comments" i],[aria-label="コメント"]';

const buttons = 'button,[role="button"]';
const likeMarker = '[data-e2e="like-icon"],[data-e2e="browse-like-icon"]';
const saveMarker =
  '[data-e2e="favorite-icon"],[data-e2e="browse-favorite-icon"],[data-e2e="collect-icon"],[data-e2e="browse-collect-icon"]';
const markers = likeMarker + ',' + saveMarker;

// TikTok のボタン名から操作の種類と選択状態を読む。「いいねを取り消す」なら選択済み。
function labelState(raw: string): [SocialAction, boolean] | undefined {
  const label = raw
    .trim()
    .toLowerCase()
    .replace(/[「」『』!！]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[.,、。\s]+[\d,.]+.*$/, '')
    .replace(/[.。]$/, '')
    // 日本語の個別投稿では「お気に入りに追加します。669人が…」のように案内される。
    .replace(/^(お気に入りに追加|お気に入りから削除)します$/, '$1');

  if (/^(?:like(?: (?:this )?(?:video|post|photo|reel))?|(?:動画に)?いいね(?:する)?)$/.test(label))
    return ['like', false];
  if (
    /^(?:unlike(?: (?:video|post|photo|reel))?|remove like|(?:動画の)?いいね(?:済み|を?(?:取り消す|取り消し|解除する|解除)))$/.test(
      label,
    )
  )
    return ['like', true];

  if (
    /^(?:save(?: post)?|bookmark|add (?:video )?to favou?rites|favou?rite|保存(?:する)?|セーブ(?:する|に追加)?|お気に入りに追加|コレクションに保存)$/.test(
      label,
    )
  )
    return ['bookmark', false];
  if (
    /^(?:unsave|saved|remove(?: (?:video )?from (?:saved|favou?rites|collection))?|remove bookmark|削除(?:する)?|(?:保存|セーブ)(?:済み|を?(?:取り消す|取り消し|解除|解除する))|(?:保存済み|セーブ|お気に入り|コレクション)から削除)$/.test(
      label,
    )
  )
    return ['bookmark', true];
}

function controlState(control: Element) {
  const marker = control.matches(markers) ? control : control.querySelector(markers);
  const icon = control.querySelector('svg');
  let action: SocialAction | undefined;
  if (marker) action = marker.matches(likeMarker) ? 'like' : 'bookmark';

  let fromLabel: boolean | undefined;
  let pressed: boolean | undefined;

  // アイコンとラベルで操作の種類が食い違う場合は、どちらの操作とも判断しない。
  for (const node of [control, marker, icon]) {
    if (!node) continue;
    const value = node.getAttribute('aria-pressed') ?? node.getAttribute('aria-checked');
    if (value === 'true' || value === 'false') pressed ??= value === 'true';

    const state = labelState(
      node.getAttribute('aria-label') ||
        node.getAttribute('title') ||
        node.querySelector('svg title')?.textContent ||
        '',
    );
    if (state) {
      if (action && action !== state[0]) return;
      action = state[0];
      fromLabel = state[1];
    }
  }

  const active = pressed ?? fromLabel;
  if (!action || active === undefined) return;
  return { action, active };
}

// クリックされたカードだけから URL を特定する。
// プロフィールや別の投稿、コメント内のリンクは除外する。
function postLink(control: Element): { url: string } | undefined {
  const { origin, href } = control.ownerDocument.location;
  if (origin !== socialOrigins.tiktok) return;
  const card = control.closest(item);
  const detail = socialLink(origin, href);
  if (!card) return detail ? { url: detail } : undefined;

  // 同じカードに異なる投稿へのリンクが複数あれば、対象を特定できないので保存を見送る。
  const selector = 'a[href*="/video/"],a[href*="/photo/"]';
  let url: string | undefined;
  for (const a of card.querySelectorAll<HTMLAnchorElement>(selector)) {
    if (a.closest(item) !== card || a.closest(comments)) continue;
    const link = socialLink(origin, a.href);
    if (!link) continue;
    if (url && url !== link) return;
    url = link;
  }
  if (url) return { url };

  // リンクがないカードでは、投稿者のプロフィールと動画 ID から URL を組み立てる。
  const id = card.getAttribute('data-video-id');
  const author = card.querySelector<HTMLAnchorElement>(
    'a[data-e2e="video-author-uniqueid"],a[data-e2e="video-author-avatar"]',
  );
  if (
    id &&
    /^[1-9]\d{0,19}$/.test(id) &&
    author?.origin === origin &&
    author.closest(item) === card &&
    /^\/@[\w.]+\/?$/.test(author.pathname)
  ) {
    const video = socialLink(origin, origin + author.pathname.replace(/\/$/, '') + '/video/' + id);
    if (video) return { url: video };
  }
  return detail ? { url: detail } : undefined;
}

function tiktokTarget(target: Element): SocialIntent | undefined {
  const { pathname } = target.ownerDocument.location;
  if (
    target.closest(comments + ',nav,aside,[role="menu"],[role="menuitem"]') ||
    /^\/(?:direct|messages|stories|live|inbox|accounts)(?:\/|$)/.test(pathname)
  )
    return;

  const control = target.closest(buttons) ?? target.closest(markers);
  if (!control || control.matches(':disabled,[aria-disabled="true"]')) return;
  const state = controlState(control);
  if (!state) return;

  const link = postLink(control);
  if (!link) return;
  const { url } = link;
  const { action } = state;

  // 押下後にボタン全体が交換された場合は、そのボタン専用の親要素の中だけを探す。
  const parent = control.parentElement;
  const wrapper =
    parent?.matches('span,div') && parent.childElementCount === 1 && !parent.matches(item + ',' + buttons)
      ? parent
      : undefined;

  const currentControl = () => {
    if (!wrapper) return control;
    const child = wrapper.firstElementChild;
    return wrapper.childElementCount === 1 && child?.matches(buttons + ',' + markers) ? child : undefined;
  };

  return {
    url,
    action,
    element: wrapper ?? control,
    current: () => {
      const button = currentControl();
      return !!button?.isConnected && postLink(button)?.url === url;
    },
    active: () => {
      const button = currentControl();
      const updated = button && controlState(button);
      return updated?.action === action && updated.active;
    },
  };
}

export const tiktok: CaptureAdapter = {
  target: tiktokTarget,
  cardSelector: 'article,[role="article"],[data-e2e="recommend-list-item-container"]',
};
