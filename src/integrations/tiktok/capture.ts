import { socialLink, socialOrigins } from '../../lib/social';
import { innerLabel, videoSelection } from '../../content/social-controls';
import type { CaptureAdapter, SocialIntent } from '../capture';

const item =
  'article,[role="article"],[data-e2e="recommend-list-item-container"],[data-testid="recommend-list-item-container"],[data-testid="reel-item"],[data-video-id]';
const comments =
  '[data-e2e*="comment" i],[data-testid*="comment" i],[data-comment-id],[aria-label="Comments" i],[aria-label="コメント"]';

const buttons = 'button,[role="button"]';
const markerFor = (...names: string[]) =>
  names.map((name) => '[data-e2e="' + name + '"],[data-testid="' + name + '"]').join(',');
const likeMarker = markerFor('like-icon', 'browse-like-icon');
const saveMarker = markerFor('favorite-icon', 'browse-favorite-icon', 'collect-icon', 'browse-collect-icon');
const markers = likeMarker + ',' + saveMarker;

// TikTok のボタン名から操作の種類と選択状態を読む。「いいねを取り消す」なら選択済み。
function labelState(raw: string): ['like' | 'bookmark', boolean] | undefined {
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
  const nodes = [control, ...control.querySelectorAll(markers + ',svg')];
  let action: 'like' | 'bookmark' | undefined;

  let fromLabel: boolean | undefined;

  // アイコンとラベルで操作の種類が食い違う場合は、どちらの操作とも判断しない。
  for (const node of nodes) {
    for (const kind of ['like', 'bookmark'] as const) {
      if (!node.matches(kind === 'like' ? likeMarker : saveMarker)) continue;
      if (action && action !== kind) return;
      action = kind;
    }
    const raw =
      node.getAttribute('aria-label') ||
      innerLabel(node) ||
      node.getAttribute('title') ||
      node.getAttribute('data-tooltip') ||
      node.querySelector('svg title')?.textContent ||
      '';
    if (/\bcomments?\b|コメント|\bdislike\b/i.test(raw)) return;
    const state = labelState(raw);
    if (state) {
      if (action && action !== state[0]) return;
      if (fromLabel !== undefined && state[1] !== fromLabel) return;
      action = state[0];
      fromLabel = state[1];
    }
  }

  if (!action) return;
  const pressed = videoSelection(nodes, action);
  if (pressed === null) return;
  const active = pressed ?? fromLabel;
  if (active === undefined) return;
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
  const id = card.getAttribute('data-video-id');
  if (id !== null && !/^[1-9]\d{0,19}$/.test(id)) return;
  if (url) return !id || url.endsWith('/' + id) ? { url } : undefined;

  // リンクがないカードでは投稿者のプロフィールが一人に絞れる場合だけ補う。
  if (id) {
    let author: string | undefined;
    for (const anchor of card.querySelectorAll<HTMLAnchorElement>(
      'a:is(' + markerFor('video-author-uniqueid', 'video-author-avatar') + ')',
    )) {
      if (anchor.closest(item) !== card || anchor.closest(comments)) continue;
      if (
        anchor.origin !== origin ||
        anchor.username ||
        anchor.password ||
        !/^\/@[\w.]+\/?$/.test(anchor.pathname)
      )
        return;
      const path = anchor.pathname.replace(/\/$/, '');
      if (author && author !== path) return;
      author = path;
    }
    if (author) {
      const video = socialLink(origin, origin + author + '/video/' + id);
      if (video) return { url: video };
    }
    if (!detail?.endsWith('/' + id)) return;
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

  return {
    url,
    action,
    element: control,
    followReplacement: true,
    current: () => control.isConnected && postLink(control)?.url === url,
    active: () => {
      const updated = controlState(control);
      return updated?.action === action && updated.active;
    },
  };
}

export const tiktok: CaptureAdapter = {
  target: tiktokTarget,
  cardSelector: item,
};
