import { socialLink, type SocialAction } from '../../lib/social';
import { label, pressed } from '../../content/social-controls';
import type { CaptureAdapter, SocialIntent } from '../capture';

const controls =
  'button,[role="button"],[role="menuitem"],[data-ga4-label="bookmark_button"],[data-ga4-label="like_button"]';
const exclude =
  '#comments,[data-ga4-label*="comment" i],[data-ga4-label*="recommend" i],[data-ga4-label*="thumbnail"]';

function pixivTarget(target: Element): SocialIntent | undefined {
  const { origin, href } = target.ownerDocument.location;
  const url = socialLink(origin, href);
  if (!url || target.closest(exclude)) return;
  const button = target.closest(controls);
  if (!button) return;

  // 作品詳細の下に並ぶ、同じ作者の別作品を誤って保存しないようにする。
  if (
    target.closest(
      'li,aside,nav,[role="listitem"],[data-ga4-label="works_list"],[data-ga4-label="work_card"]',
    )
  )
    return;

  const marker = button.closest(
    '[data-ga4-label="bookmark_button"],[data-ga4-label="like_button"],[data-click-label="bookmark"],[data-click-label="like"]',
  );
  const key = marker?.getAttribute('data-ga4-label') ?? marker?.getAttribute('data-click-label');
  const name =
    label(button) ||
    label(target) ||
    button.querySelector('svg title')?.textContent ||
    button.textContent?.trim() ||
    '';

  let action: SocialAction;
  if (
    key === 'bookmark_button' ||
    key === 'bookmark' ||
    /^(?:ブックマーク(?:する|に追加|を解除|済み)?|bookmark|remove bookmark)$/i.test(name)
  )
    action = 'bookmark';
  else if (key === 'like_button' || key === 'like' || /^(?:いいね|like)[！!]?(?:\s*[0-9,]+)?$/i.test(name))
    action = 'like';
  else return;

  const owner = button.closest('[data-illust-id],[data-novel-id]');
  if (
    owner &&
    !url.endsWith(
      (owner.hasAttribute('data-novel-id') ? '?id=' : '/') +
        (owner.getAttribute('data-illust-id') ?? owner.getAttribute('data-novel-id')),
    )
  )
    return;

  // 選択状態の属性がない場合は、ボタン名やハートの色など、操作後の見た目から判定する。
  const active = () =>
    pressed(button) ??
    (/(?:解除|済み|削除|remove bookmark|bookmarked|liked)/i.test(label(button)) ||
      (action === 'like' && button.matches(':disabled,[aria-disabled="true"]')) ||
      !!button.querySelector('svg[class*="ff4060" i],svg[fill="#ff4060" i],path[fill="#ff4060" i]') ||
      button.matches('[data-bookmarked="true"],[data-liked="true"]'));
  return { url, action, element: button, active };
}

export const pixiv: CaptureAdapter = { target: pixivTarget };
