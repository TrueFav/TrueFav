import { socialLink, type SocialAction } from '../../lib/social';
import { label, pressed } from '../../content/social-controls';
import type { CaptureAdapter, SocialIntent } from '../capture';

const controls = 'button,[role="button"],ytd-menu-service-item-renderer,[role="menuitem"]';
const options = [
  'ytd-playlist-add-to-option-renderer',
  'yt-playlist-add-to-option-view-model',
  'yt-list-item-view-model',
  '[role="menuitemcheckbox"]',
  '[role="checkbox"]',
  'tp-yt-paper-checkbox',
  'input[type="checkbox"]',
].join(',');
const playlists = [
  'ytd-add-to-playlist-renderer',
  'ytd-playlist-add-to-option-renderer',
  'yt-playlist-add-to-option-view-model',
  'yt-add-to-playlist-view-model',
  'yt-playlist-add-to-view-model',
  '[role="dialog"][aria-label*="再生リスト"]',
  '[role="dialog"][aria-label*="playlist" i]',
].join(',');
const checked = ['[aria-checked]', '[aria-pressed]', 'tp-yt-paper-checkbox', 'input[type="checkbox"]'].join(
  ',',
);

const exclude = [
  'ytd-comment-thread-renderer',
  'ytd-comment-view-model',
  'ytd-comment-renderer',
  'ytd-compact-video-renderer',
  'ytd-rich-item-renderer',
  'ytd-playlist-panel-video-renderer',
  'yt-live-chat-renderer',
  '#comments',
].join(',');

function youtubeSaveAction(control: Element): SocialAction {
  const option =
    control.closest(
      'ytd-playlist-add-to-option-renderer,yt-playlist-add-to-option-view-model,yt-list-item-view-model',
    ) ?? control;
  if (option.matches('[playlist-id="WL"],[data-playlist-id="WL"]')) return 'later';

  // 「後で見る」のリスト ID が表示されない場合は、ボタン名や項目名から判定する。
  const later = /^(?:保存先[：:]\s*|save to )?(?:後で見る|あとで見る|watch later)(?:に保存|に追加|\s|$)/i;
  return [label(control), label(option), option.textContent?.trim()].some(
    (value) => value && later.test(value),
  )
    ? 'later'
    : 'bookmark';
}

function youtubeTarget(target: Element, menuUrl?: string): SocialIntent | undefined {
  const { origin, href, pathname } = target.ownerDocument.location;
  const url = socialLink(origin, href);
  if (!url || target.closest(exclude)) return;
  const button = target.closest(controls);

  // 再生リストの選択は、そのメニューを開いた動画と対応するときだけ採用する。
  if (menuUrl === url) {
    const option = target.closest(options);
    if (option?.closest(playlists)) {
      const box = option.matches(checked) ? option : option.querySelector(checked);
      if (box)
        return { url, action: youtubeSaveAction(box), element: box, active: () => pressed(box) === true };
    }
  }

  if (!button) return;
  const player = button.closest('ytd-watch-flexy[video-id]');
  if (player && player.getAttribute('video-id') !== new URL(url).searchParams.get('v')) return;

  // ショート動画では前後の動画も画面内に残るため、再生中のものに限定する。
  if (
    pathname.startsWith('/shorts/') &&
    !button.closest('ytd-reel-video-renderer[is-active],ytd-reel-video-renderer[active],#shorts-player')
  )
    return;
  if (
    !button.closest(
      'ytd-watch-metadata,#top-level-buttons-computed,#above-the-fold,ytd-reel-video-renderer,#shorts-player,ytd-menu-popup-renderer,yt-sheet-view-model',
    )
  )
    return;

  const name = label(button) || button.textContent?.trim() || '';
  if (button.closest('dislike-button-view-model,#dislike-button') || /低評価|dislike/i.test(name)) return;
  const active = () => pressed(button) === true;

  if (
    button.closest('like-button-view-model,#like-button') ||
    /高く評価|高評価|^like(?: this video)?\b/i.test(name)
  ) {
    if (pressed(button) === undefined) return;
    return { url, action: 'like', element: button, active };
  }

  if (
    /^(?:保存|再生リストに保存|(?:あと|後)で見る(?:に保存|に追加)?|watch later|save(?: to (?:playlist|watch later))?)$/i.test(
      name,
    ) ||
    button.closest('yt-button-view-model#save-button')
  ) {
    return { url, action: youtubeSaveAction(button), element: button, active, menu: true };
  }
}

export const youtube: CaptureAdapter = {
  target: youtubeTarget,
  inMenu: (element) => !!element.closest(playlists),
};
