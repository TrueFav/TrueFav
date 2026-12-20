import { pixivArtworkId, socialLink, type SocialAction } from '../../lib/social';
import { buttonName, buttons, pressed } from '../../content/social-controls';
import type { CaptureAdapter, SocialIntent } from '../capture';

// 計測用の属性が変わっても、操作名そのものが同じなら使える。関連作品用の名前とは部分一致させない。
function actionMarker(action: 'like' | 'bookmark') {
  return ['data-ga4-label', 'data-click-label', 'data-testid', 'data-action']
    .flatMap((attr) =>
      [action, action + '_button', action + '-button'].map((value) => `[${attr}="${value}" i]`),
    )
    .join(',');
}
const bookmarkMarker = actionMarker('bookmark') + ',.gtm-main-bookmark';
const likeMarker = actionMarker('like');
const exclude =
  '#comments,[data-comment-id],.gtm-illust-recommend-bookmark,' +
  ['data-ga4-label', 'data-click-label', 'data-testid', 'data-action']
    .flatMap((attr) => ['comment', 'recommend', 'thumbnail'].map((value) => `[${attr}*="${value}" i]`))
    .join(',');

const bookmarkName =
  /^(?:ブックマーク(?:する|に追加|を追加|を解除|を削除|済み|を編集|しました)?|bookmark(?:ed)?|add to bookmarks|remove (?:bookmark|from bookmarks))$/i;
const bookmarkedName =
  /^(?:ブックマーク(?:を解除|を削除|済み|を編集|しました)|remove (?:bookmark|from bookmarks)|bookmarked)$/i;
const heartColor = /^(?:#ff4060|rgb\(255,\s*64,\s*96\))$/i;
const likeName = /^(?:いいね(?:する|しました|済み|を解除|を取り消す)?|like|liked|unlike)$/i;

// 再描画の途中で外枠とボタンが別の作品を指すときは、近い方を採用せず両方の一致を待つ。
function matchesWork(target: Element, url: string) {
  const selector = '[data-illust-id],[data-artwork-id],[data-novel-id]';
  let owner = target.closest(selector);
  while (owner) {
    for (const attr of ['data-illust-id', 'data-artwork-id', 'data-novel-id']) {
      const id = owner.getAttribute(attr);
      if (
        id !== null &&
        (!/^[1-9]\d*$/.test(id) || !url.endsWith((attr === 'data-novel-id' ? '?id=' : '/') + id))
      )
        return false;
    }
    owner = owner.parentElement?.closest(selector) ?? null;
  }
  return true;
}

// 登録後のハートは作品ページではなく、ブックマーク編集画面にリンクする。
// 関連作品のハートを拾わないように、リンク先の作品 ID まで確かめる。
function editsCurrentArtwork(link: HTMLAnchorElement, work: string) {
  const id = pixivArtworkId(work);
  if (!id) return false;
  const url = new URL(link.href);
  if (url.origin !== link.ownerDocument.location.origin || url.pathname !== '/bookmark_add.php') return false;
  const types = url.searchParams.getAll('type');
  const ids = url.searchParams.getAll('illust_id');
  return types.length === 1 && types[0] === 'illust' && ids.length === 1 && ids[0] === id;
}

// ハートは fill 属性がなくても、CSS の色を継承して赤くなる。
// hover 用のクラス名に色が含まれるだけでは登録済みとは判断しない。
function redHeart(button: Element) {
  const win = button.ownerDocument.defaultView;
  const icons = button.matches('svg') ? [button] : button.querySelectorAll('svg');
  for (const icon of icons) {
    if (icon.closest('[hidden]') || win?.getComputedStyle(icon).display === 'none') continue;
    for (const part of [icon, ...icon.querySelectorAll('path,use')]) {
      if (part.closest('defs,mask,clipPath')) continue;
      const style = win?.getComputedStyle(part);
      if (style?.display === 'none' || style?.visibility === 'hidden') continue;
      if (part.classList.contains('text-[#ff4060]') || part.classList.contains('fill-[#ff4060]')) return true;
      const fill = style?.fill || part.getAttribute('fill');
      if (heartColor.test(fill || '')) return true;
      if ((!fill || fill === 'currentColor') && heartColor.test(style?.color || '')) return true;
    }
  }
  return false;
}

function bookmarkActive(button: Element, named: boolean) {
  // 解除時に色が残っていても、サイトが明示した未登録状態を優先する。
  const selected = pressed(button);
  const saved = button.getAttribute('data-bookmarked');
  if (selected === false || saved === 'false') return false;
  if (button.matches('[data-state="off"],[data-state="unchecked"]')) return false;
  if (!named) return redHeart(button);
  if (selected || saved === 'true') return true;
  const name = buttonName(button);
  if (/^(?:ブックマークを(?:解除|削除)しました|unbookmarked|bookmark removed)$/i.test(name)) return false;
  return (
    button.matches('[data-state="on"],[data-state="checked"],.is-bookmarked') ||
    bookmarkedName.test(name) ||
    redHeart(button)
  );
}

function likeActive(button: Element) {
  const selected = pressed(button);
  if (
    selected === false ||
    button.matches('[data-liked="false"],[data-state="off"],[data-state="unchecked"]')
  )
    return false;
  const name = buttonName(button);
  if (/^(?:いいねを(?:解除|取り消)しました|like removed|unliked)$/i.test(name)) return false;
  return (
    !!selected ||
    /^(?:いいね(?:を解除|を取り消す|済み|しました)|liked|unlike)$/i.test(name) ||
    button.matches(
      ':disabled,[aria-disabled="true"],[data-liked="true"],[data-state="on"],[data-state="checked"]',
    ) ||
    redHeart(button)
  );
}

function pixivTarget(target: Element): SocialIntent | undefined {
  const { origin, href } = target.ownerDocument.location;
  const url = socialLink(origin, href);
  if (!url || target.closest(exclude) || !matchesWork(target, url)) return;

  // 作品詳細の下に並ぶ、同じ作者の別作品を誤って保存しないようにする。
  if (
    target.closest(
      'li,aside,nav,[role="listitem"],[data-ga4-label="works_list"],[data-ga4-label="work_card"]',
    )
  )
    return;

  const link = target.closest<HTMLAnchorElement>('a[href]');
  const editLink = link && editsCurrentArtwork(link, url) ? link : null;
  if (link && !editLink && socialLink(origin, link.href) !== url) return;
  const button = editLink ?? target.closest(buttons) ?? target.closest(bookmarkMarker + ',' + likeMarker);
  if (!button) return;

  const name = buttonName(button) || buttonName(target);
  const marker = (selector: string) => !!(button.closest(selector) || button.querySelector(selector));
  const like =
    marker(likeMarker) ||
    likeName.test(name) ||
    (!name && button.matches('[data-liked="true"],[data-liked="false"]'));
  const bookmark =
    !!editLink ||
    marker(bookmarkMarker) ||
    bookmarkName.test(name) ||
    (!name && button.matches('[data-bookmarked="true"],[data-bookmarked="false"]'));
  if (like && bookmark) return;

  let action: SocialAction;
  if (like) action = 'like';
  else if (bookmark) action = 'bookmark';
  // ラベルなしの作品操作は、押したアイコン自体がハートの色になる場合だけ採用する。
  else if (
    !name &&
    button.closest('main') &&
    button.querySelector('svg') &&
    !button.matches('[aria-haspopup],[aria-expanded]')
  )
    action = 'bookmark';
  else return;

  return {
    url,
    action,
    element: button,
    followReplacement: true,
    active: () => (action === 'like' ? likeActive(button) : bookmarkActive(button, bookmark)),
  };
}

export const pixiv: CaptureAdapter = { target: pixivTarget };
