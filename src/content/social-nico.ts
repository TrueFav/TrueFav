import { mediaPost, socialLink, type SocialAction } from '../lib/social';
import type { SocialIntent } from '../integrations/capture';
import { blocked, buttonName, buttons, toggled } from './social-controls';

const nicoControls =
  '.clip_button,.clip_btn,.clip-button,#clip_button,[data-clip],[data-anchor*="mylist" i],[data-anchor*="like-button" i],[aria-pressed],a[title]';
const markers = ['data-anchor', 'data-testid', 'data-action'];
const markerSelector = markers.map((attr) => `[${attr}]`).join(',');
const excluded =
  blocked +
  ',[data-video-card],.VideoCard,.comment,.recommend,' +
  markers
    .flatMap((attr) => ['recommend', 'comment', 'related'].map((value) => `[${attr}*="${value}" i]`))
    .join(',');

const added =
  /(?:マイリスト|クリップ|イラスト).{0,60}(?:追加|登録|保存|クリップ)(?:しました|されました)|クリップしました/;
const laterAdded = /(?:あとで見る|後で見る).{0,60}(?:追加|登録|保存)(?:しました|されました)/;

type SaveAction = (button: Element, label: string, marker: string) => SocialAction | undefined;

// 操作名がボタンから内側のアイコンに移っても拾う。文字と属性が別の操作なら推測しない。
function buttonAction(button: Element, saveAction: SaveAction) {
  const label = buttonName(button);
  const actions = new Set<SocialAction>();
  if (
    /^(?:この(?:動画|イラスト)に)?いいね(?:する|済み|しました|を取り消す|を解除)?$|^(?:un)?like$/i.test(label)
  )
    actions.add('like');
  const named = saveAction(button, label, '');
  if (named) actions.add(named);

  for (const item of [button, ...button.querySelectorAll(markerSelector)]) {
    for (const attr of markers) {
      const marker = item.getAttribute(attr)?.toLowerCase().replaceAll('_', '-');
      if (!marker) continue;
      if (/^(?:watch-)?like-button$/.test(marker)) actions.add('like');
      const action = saveAction(button, '', marker);
      if (action) actions.add(action);
    }
  }
  if (actions.size === 1) return [...actions][0];
}

// おすすめ欄や他作品のリンク内の操作は、表示中の作品の成功通知と結び付けない。
function sameWork(target: Element, network: 'seiga' | 'niconico', url: string) {
  if (target.closest(excluded)) return false;
  const selector = '[data-video-id],[data-illust-id],a[href],[data-href]';
  let owner = target.closest(selector);
  while (owner) {
    const video = owner.getAttribute('data-video-id');
    const illust = owner.getAttribute('data-illust-id');
    if (video !== null && (network !== 'niconico' || !url.endsWith('/' + video))) return false;
    if (illust !== null && (network !== 'seiga' || !url.endsWith('/im' + illust.replace(/^im/, ''))))
      return false;
    const href = owner.getAttribute('data-href') ?? owner.getAttribute('href');
    if (href) {
      const work = mediaPost(new URL(href, target.ownerDocument.location.href).href);
      if (work && work.url !== url) return false;
    }
    owner = owner.parentElement?.closest(selector) ?? null;
  }
  return true;
}

// 動画と静画で共通の操作と成功通知。作品ごとに違う保存ボタンの判定だけ受け取る。
export function nicoTarget(
  target: Element,
  network: 'seiga' | 'niconico',
  saveAction: SaveAction,
): SocialIntent | undefined {
  const { origin, href } = target.ownerDocument.location;
  const url = socialLink(origin, href);
  const button = target.closest(buttons) ?? target.closest(nicoControls);
  if (!url || !button || !sameWork(target, network, url)) return;
  const action = buttonAction(button, saveAction);
  if (!action) return;

  // マイリストやクリップの追加では、利用者が保存先を選ぶ時間も見込んで通知を待つ。
  return {
    url,
    element: button,
    action,
    current: () =>
      socialLink(origin, button.ownerDocument.location.href) === url &&
      (!button.isConnected ||
        (sameWork(button, network, url) && buttonAction(button, saveAction) === action)),
    active: () => {
      if (button.matches('[data-state="off"],[data-state="unchecked"],[data-active="false"]')) return false;
      return (
        toggled(button) ??
        /(?:取り消す|解除|から削除|済み|を編集|いいねしました|unlike)$/i.test(buttonName(button))
      );
    },
    notice: action === 'like' ? /いいね[！!]?しました/ : action === 'later' ? laterAdded : added,
    wait: action === 'like' ? 8000 : 30000,
  };
}
