import { socialLink, type SocialAction } from '../lib/social';
import type { SocialIntent } from '../integrations/capture';
import { blocked, buttonName, buttons, toggled } from './social-controls';

const nicoControls =
  '.clip_button,.clip_btn,.clip-button,#clip_button,[data-clip],[data-anchor*="mylist" i],[data-anchor*="like-button" i],a[title]';

const added =
  /(?:マイリスト|クリップ|イラスト).{0,60}(?:追加|登録|保存|クリップ)(?:しました|されました)|クリップしました/;
const laterAdded = /(?:あとで見る|後で見る).{0,60}(?:追加|登録|保存)(?:しました|されました)/;

// 動画と静画で共通の操作と成功通知。作品ごとに違う保存ボタンの判定だけ受け取る。
export function nicoTarget(
  target: Element,
  network: 'seiga' | 'niconico',
  saveAction: (button: Element, label: string, marker: string) => SocialAction | undefined,
): SocialIntent | undefined {
  const { origin, href } = target.ownerDocument.location;
  const url = socialLink(origin, href);
  if (
    !url ||
    target.closest(
      blocked +
        ',[data-video-card],.VideoCard,.comment,.recommend,[data-anchor*="recommend" i],[data-anchor*="comment" i]',
    )
  )
    return;

  const button = target.closest(buttons + ',' + nicoControls);
  if (!button) return;

  // ページ内の別作品を保存しないよう、ボタンに対応する作品 ID があれば URL と照合する。
  const owner = button.closest('[data-video-id],[data-illust-id]');
  const id = owner?.getAttribute('data-video-id') ?? owner?.getAttribute('data-illust-id');
  if (id && !url.endsWith('/' + id) && !(network === 'seiga' && url.endsWith('/im' + id))) return;

  const label = buttonName(button);
  const marker = button.getAttribute('data-anchor') ?? '';
  const like =
    /^(?:この動画に)?いいね(?:する|済み|を取り消す|を解除)?$|^(?:un)?like$/i.test(label) ||
    /^(?:watch-)?like-button$/i.test(marker);
  const action = like ? 'like' : saveAction(button, label, marker);
  if (!action) return;

  // マイリストやクリップの追加では、利用者が保存先を選ぶ時間も見込んで通知を待つ。
  return {
    url,
    element: button,
    action,
    active: () => toggled(button) ?? /(?:取り消|解除|削除|済み|を編集|unlike)/i.test(buttonName(button)),
    notice: action === 'like' ? /いいね[！!]?しました/ : action === 'later' ? laterAdded : added,
    wait: action === 'like' ? 8000 : 30000,
  };
}
