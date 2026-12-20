import { socialLink, type SocialAction } from '../../lib/social';
import { buttonName, label, pressed, videoSelection } from '../../content/social-controls';
import type { CaptureAdapter, SocialIntent } from '../capture';

const controls = 'button,[role="button"],ytd-menu-service-item-renderer,[role="menuitem"]';
const playerControls =
  'ytd-watch-metadata,#top-level-buttons-computed,#above-the-fold,ytd-reel-video-renderer,#shorts-player,ytd-watch-flexy[video-id] #actions';
const popup = 'ytd-menu-popup-renderer,yt-sheet-view-model,[role="menu"]';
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
  '[aria-label*="保存先"]',
  '[aria-label*="save video to" i]',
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
  'yt-lockup-view-model',
  'ytd-rich-item-renderer',
  'ytd-playlist-panel-video-renderer',
  'yt-live-chat-renderer',
  '#comments',
  '[data-comment-id]',
  '#related',
  '[hidden]',
  '[aria-hidden="true"]',
  '[inert]',
].join(',');

const watchLater =
  /^(?:保存先[：:]\s*|save to )?(?:後で見る|あとで見る|watch later)(?:に保存|に追加|[、,\s]|$)/i;

function youtubeSaveAction(control: Element): SocialAction {
  const option =
    control.closest(
      'ytd-playlist-add-to-option-renderer,yt-playlist-add-to-option-view-model,yt-list-item-view-model',
    ) ?? control;
  if (option.matches('[playlist-id="WL"],[data-playlist-id="WL"]')) return 'later';

  // 「後で見る」のリスト ID が表示されない場合は、ボタン名や項目名から判定する。
  return [label(control), label(option), option.textContent?.trim()].some(
    (value) => value && watchLater.test(value),
  )
    ? 'later'
    : 'bookmark';
}

// 新しい「保存先」では、例「Watch later, 非公開, 選択されています」のように
// 項目名の末尾に状態が付く。名前の中のカンマや「選択」を状態と取り違えない。
const menuItem = '[role="menuitem"],[role="menuitemcheckbox"],[role="option"]';

function playlistState(item: Element) {
  const match =
    /^(.+)[,、]\s*(非公開|限定公開|公開|private|unlisted|public)[,、]\s*(選択されています|選択されていません|selected|not selected)[。.]?$/i.exec(
      label(item),
    );
  if (match) return { name: match[1].trim(), selected: /^(選択されています|selected)$/i.test(match[3]) };

  // 保存先の一覧で、状態が独立した属性になっている場合。
  if (!item.closest(playlists)) return;
  const selected = item.getAttribute('aria-selected');
  const name = label(item) || item.textContent?.trim();
  if (name && (selected === 'true' || selected === 'false')) return { name, selected: selected === 'true' };
}

// 通知はクリックした保存先だけに照合する。名前は保存データに含めない。
function addedToPlaylist(name: string, action: SocialAction) {
  const list =
    action === 'later' ? '(?:後で見る|あとで見る|watch later)' : name.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
  const japanese = `(?:動画を\\s*)?[「『"“]?\\s*${list}\\s*[」』"”]?\\s*に(?:保存|追加)(?:しました|されました)`;
  // 「Watch later 2」など、先頭だけ同じ別の保存先を除く。
  const english = `(?:video )?(?:added|saved) to ["“]?${list}["”]?\\.?\\s*(?:undo|view playlist|see list|change)?$`;
  return new RegExp(`^(?:${japanese}|${english})`, 'i');
}

function playlistSelection(target: Element, url: string): SocialIntent | undefined {
  const item = target.closest(menuItem) ?? target.closest('yt-list-item-view-model')?.querySelector(menuItem);
  if (!item) return;
  const state = playlistState(item);
  if (!state) return;

  const action =
    /^(?:後で見る|あとで見る|watch later)$/i.test(state.name) ||
    item.closest('[playlist-id="WL"],[data-playlist-id="WL"]')
      ? 'later'
      : 'bookmark';
  const watchRoot =
    item.closest('[role="group"][aria-label*="保存先"],[role="group"][aria-label*="save video to" i]') ??
    item.closest('[role="menu"],[role="listbox"]') ??
    item.parentElement ??
    item;
  const index = Array.from(watchRoot.querySelectorAll(menuItem)).indexOf(item);
  return {
    url,
    action,
    element: item,
    watchRoot,
    notice: addedToPlaylist(state.name, action),
    active() {
      // 行が差し替わった場合も、同じ位置の同じ保存先だけを調べる。
      const current = watchRoot.contains(item) ? item : watchRoot.querySelectorAll(menuItem)[index];
      const next = current && playlistState(current);
      return next?.name === state.name && next.selected;
    },
  };
}

function sameVideo(target: Element, url: string) {
  const id = new URL(url).searchParams.get('v');
  let owner = target.closest('[video-id],[data-video-id]');
  while (owner) {
    for (const attr of ['video-id', 'data-video-id']) {
      if (owner.hasAttribute(attr) && owner.getAttribute(attr) !== id) return false;
    }
    owner = owner.parentElement?.closest('[video-id],[data-video-id]') ?? null;
  }
  return true;
}

// Shortsでは次の動画も描画済みの場合がある。動画枠の中に異なる固定リンクがあれば見送る。
function currentShort(button: Element, url: string) {
  const reel = button.closest('ytd-reel-video-renderer');
  if (!reel) return !!button.closest('#shorts-player');
  if (reel.matches('[is-active="false"],[active="false"]')) return false;
  const links = reel.querySelectorAll<HTMLAnchorElement>(
    '#shorts-player a.ytp-title-link[href],#shorts-player a[href*="/shorts/"]',
  );
  for (const link of links) {
    if (
      link.closest('ytd-reel-video-renderer') !== reel ||
      socialLink(button.ownerDocument.location.origin, link.href) !== url
    )
      return false;
  }
  return (
    !!links.length ||
    reel.matches('[is-active],[active],[data-video-id],[video-id]') ||
    !!button.closest('#shorts-player')
  );
}

function youtubeTarget(target: Element, menuUrl?: string): SocialIntent | undefined {
  const { origin, href, pathname } = target.ownerDocument.location;
  const url = socialLink(origin, href);
  if (!url || target.closest(exclude) || target.closest('[disabled],[aria-disabled="true"]')) return;
  if (!sameVideo(target, url)) return;
  const button = target.closest(controls);

  // 再生リストの選択は、そのメニューを開いた動画と対応するときだけ採用する。
  if (menuUrl === url) {
    const selection = playlistSelection(target, url);
    if (selection) return selection;

    // チェックボックスがある従来の保存先。
    const option = target.closest(options);
    if (option?.closest(playlists)) {
      const box = option.matches(checked) ? option : option.querySelector(checked);
      if (box)
        return { url, action: youtubeSaveAction(box), element: box, active: () => pressed(box) === true };
    }
  }

  if (!button) return;
  const onPlayer = button.closest(playerControls);
  if (!onPlayer && !(menuUrl === url && button.closest(popup))) return;

  if (onPlayer && pathname.startsWith('/shorts/') && !currentShort(button, url)) return;
  const name = buttonName(button);
  if (
    button.closest('dislike-button-view-model,#dislike-button') ||
    /低く?評価|dislike|コメント|\bcomments?\b/i.test(name)
  )
    return;
  const active = () => pressed(button) === true;

  if (
    button.closest('like-button-view-model,#like-button') ||
    /高く評価|高評価|^(?:un)?like(?: this video)?(?:[.,! ]|$)/i.test(name)
  ) {
    const state = () => videoSelection([button], 'like');
    if (!onPlayer || state() == null) return;
    return { url, action: 'like', element: button, followReplacement: true, active: () => state() === true };
  }

  // 「…」から直接「後で見る」に追加する場合は、保存先の一覧が開かない。
  if (/^(?:(?:あと|後)で見る(?:に保存|に追加)?|(?:save to )?watch later)$/i.test(name)) {
    return { url, action: 'later', element: button, active, notice: addedToPlaylist(name, 'later') };
  }

  if (
    /^(?:保存|再生リストに保存|save(?: to playlist)?)$/i.test(name) ||
    (onPlayer &&
      /^(?:その他(?:の操作|のアクション|のオプション)?|more(?: actions| options)?)$/i.test(name)) ||
    button.closest('yt-button-view-model#save-button')
  ) {
    return { url, action: 'bookmark', element: button, active, menu: true };
  }
}

export const youtube: CaptureAdapter = {
  target: youtubeTarget,
  inMenu: (element) => !!element.closest(playlists),
};
