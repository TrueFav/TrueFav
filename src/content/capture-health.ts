import type { CaptureService, SocialAction } from '../lib/social';
import { innerLabel } from './social-controls';
import { captureCandidate } from './capture-candidate';

// 保存側が投稿や操作を特定できない場合にも使える、独立した「押したボタンだけ」の確認。
// 復旧用のURL候補はタブ内で照合するだけ。本文の取得や自動での再保存は行わない。
const controls = 'button,[role="button"],[role="switch"]';
const excluded = [
  'nav,aside,blockquote,[inert],[hidden],[aria-hidden="true"],[disabled],[aria-disabled="true"]',
  '[aria-haspopup]:not([aria-haspopup="false"]),[role="menu"],[role="dialog"],[data-comment-id],.comment,#comments,#related',
  '[data-testid*="comment" i],[data-e2e*="comment" i],[data-anchor*="comment" i]',
  '[data-testid="quoteTweet"],[data-testid="quotedTweet"],[data-testid="quotePost"],[data-testid="tweetText"]',
  '.quoted-status,.status__quote,.status__content,.renote,.quote,[data-quote],[data-testid="postText"],[data-testid="card.wrapper"]',
  'ytd-comment-thread-renderer,ytd-comment-view-model,ytd-comment-renderer,dislike-button-view-model',
  'ytd-compact-video-renderer,yt-lockup-view-model,yt-live-chat-renderer,#dislike-button',
].join(',');

function inScope(button: Element, site: CaptureService) {
  if (!button.isConnected || button.closest(excluded)) return false;
  const { pathname } = button.ownerDocument.location;
  switch (site) {
    case 'x':
      return (
        !!button.closest('article,[role="article"],[data-testid="tweet"],[data-engagement-action]') &&
        !button.closest('a,[role="link"],[dir="auto"][lang]')
      );
    case 'bluesky':
      return !!button.closest(
        'article,[role="article"],[data-testid^="feedItem-"],[data-testid^="postThreadItem-"]',
      );
    case 'misskey':
    case 'mastodon':
      return !!button.closest('article,[role="article"],.status,.detailed-status');
    case 'youtube':
      return (
        /^\/(?:watch$|shorts\/|live\/)/.test(pathname) &&
        !!button.closest(
          'ytd-watch-metadata,yt-watch-metadata-view-model,yt-video-action-bar-view-model,#above-the-fold,#actions,#top-level-buttons-computed,#shorts-player,ytd-reel-video-renderer',
        )
      );
    case 'pixiv':
      return (
        /\/(?:artworks\/\d+|novel\/show\.php)\/?$/.test(pathname) &&
        !button.closest(
          'li,[role="listitem"],[data-ga4-label*="recommend" i],[data-ga4-label*="comment" i],.gtm-illust-recommend-bookmark',
        )
      );
    case 'tiktok':
      return (
        !/^\/(?:direct|messages|stories|live|inbox|accounts)(?:\/|$)/.test(pathname) &&
        (!!button.closest(
          'article,[role="article"],[data-video-id],[data-e2e="recommend-list-item-container"]',
        ) ||
          /^\/@[^/]+\/(?:video|photo)\//.test(pathname))
      );
    case 'niconico':
    case 'seiga':
      return (
        /^\/(?:watch|seiga)\//.test(pathname) && !button.closest('.recommend,.VideoCard,[data-video-card]')
      );
    default:
      return false;
  }
}

// 明示された操作名と状態の両方が必要。本文、色、件数、汎用の「保存」メニューは根拠にしない。
function toggle(button: Element, site: CaptureService) {
  if (!inScope(button, site)) return;
  const marker = button.getAttribute('data-testid') ?? '';
  const slot =
    site === 'x' && button.closest('[data-engagement-action]')?.getAttribute('data-engagement-action');
  if (slot && slot !== 'like' && slot !== 'bookmark') return;
  const name = (button.getAttribute('aria-label') || innerLabel(button) || button.getAttribute('title') || '')
    .trim()
    .replace(/[！!]$/, '')
    .replace(/^[\d.,万億KM]+\s*(?:件の(?:いいね|ブックマーク)。|(?:likes?|bookmarks?)\.)\s*/i, '')
    .replace(/\s*[（(][\d.,万KM]+(?:件のいいね|\s+likes?)?[）)]$/i, '');
  if (/comment|dislike|コメント|低く?評価|댓글|评论|評論/i.test(name)) return;
  const favorite = /^(?:お気に入り(?:に追加|に登録|から削除|を解除)?|(?:un)?favou?rite)$/i.test(name);
  // 「お気に入り」はサービスによって異なる操作。曖昧な場合は無効な操作の警告を出さない。
  const like =
    slot === 'like' ||
    /^(?:like|unlike|likeBtn)$/.test(marker) ||
    // Xでは選択後に操作名が「4件のいいね」のような件数だけになる。状態は必ず別の属性で確かめる。
    (site === 'x' &&
      button.hasAttribute('aria-pressed') &&
      /^[\d.,万億KM]+(?:件のいいね| likes?)$/i.test(name)) ||
    (site === 'youtube' && /この動画を高く評価|この動画の高評価/.test(name)) ||
    (site === 'mastodon' && favorite) ||
    (site === 'misskey' && /^(?:リアクション|リアクションを取り消す|(?:add|remove) reaction)$/i.test(name)) ||
    (site === 'tiktok' && button.matches('[data-e2e="like-icon"],[data-e2e="browse-like-icon"]')) ||
    (site === 'pixiv' && button.matches('[data-ga4-label="like_button"],[data-action="like"]')) ||
    /^(?:いいね(?:する|しました|済み|を取り消す|を解除|を外す)?|高く?評価|(?:un)?like(?: this (?:post|video))?|좋아요(?: 취소)?|(?:取消)?(?:点赞|喜欢|喜歡|讚))$/i.test(
      name,
    );
  const bookmark =
    slot === 'bookmark' ||
    /^(?:bookmark|unbookmark|removeBookmark|postBookmarkBtn)$/.test(marker) ||
    ((site === 'tiktok' || site === 'misskey') && favorite) ||
    (site === 'tiktok' && button.matches('[data-e2e="favorite-icon"],[data-e2e="collect-icon"]')) ||
    (site === 'pixiv' && button.matches('[data-ga4-label="bookmark_button"],[data-action="bookmark"]')) ||
    /^(?:ブックマーク(?:する|に追加|に追加済み|済み|を解除|から削除)?|クリップ(?:する|済み|を解除)?|投稿を保存|保存を解除|保存済み?投稿(?:に追加|から削除)|(?:remove )?bookmark(?:ed)?|(?:add to|remove from) saved posts|(?:un)?save post|북마크(?: 삭제)?|(?:取消)?(?:收藏|书签|書籤))$/i.test(
      name,
    );
  const later =
    (site === 'youtube' || site === 'niconico') && /^(?:後で見る|あとで見る|watch later)$/i.test(name);
  if (Number(like) + Number(bookmark) + Number(later) !== 1) return;
  const action: SocialAction = like ? 'like' : later ? 'later' : 'bookmark';

  // Blueskyの aria-pressed は指を置いた段階で変わるため使わない。
  const state = button.getAttribute('data-state');
  const values = [
    site !== 'bluesky' ? button.getAttribute('aria-pressed') : null,
    button.getAttribute('aria-checked'),
    like ? button.getAttribute('data-liked') : bookmark ? button.getAttribute('data-bookmarked') : null,
    site === 'seiga' && bookmark ? button.getAttribute('data-clipped') : null,
    state === 'on' || state === 'checked'
      ? 'true'
      : state === 'off' || state === 'unchecked'
        ? 'false'
        : null,
  ].filter((value) => value !== null);
  if (values.length) {
    if (values.some((value) => value !== values[0]) || !/^(?:true|false)$/.test(values[0])) return;
    return { action, selected: values[0] === 'true' };
  }
  if (site === 'x' && marker && /^(?:like|unlike|bookmark|removeBookmark|unbookmark)$/.test(marker))
    return { action, selected: marker !== action };
  if (
    name &&
    /^(?:(?:un)?like(?: this post)?|(?:remove )?bookmark(?:ed)?|(?:add to|remove from) saved posts|いいね(?:する|しました|済み|を取り消す|を外す|を解除)?|ブックマーク(?:する|に追加|に追加済み|済み|から削除|を解除)?|保存済み?投稿(?:に追加|から削除))$/i.test(
      name,
    )
  )
    return {
      action,
      selected: /^(?:unlike|remove |bookmarked)|取り消す|外す|解除|削除|済み$|しました$/i.test(name),
    };
}

export interface CaptureHealth {
  watch(target: Element, expected?: SocialAction): void;
  handled(element: Element, action: SocialAction): void;
}

export interface CaptureRecovery {
  action: SocialAction;
  candidate(): string | undefined;
}

// タブのメモリだけで管理する。診断への返信は異常の有無だけで、投稿や操作履歴は渡さない。
export function captureHealth(
  doc: Document,
  site: CaptureService,
  enabled: (action: SocialAction) => boolean,
  notify: (recovery: CaptureRecovery) => () => void,
) {
  const win = doc.defaultView!;
  const pending = new Map<
    Element,
    { action: SocialAction; cancel(): void; control(): Element | undefined }
  >();
  const missed = new Map<SocialAction, number>();
  let nextNotice = 0;
  let dismiss: (() => void) | undefined;
  function hide() {
    dismiss?.();
    dismiss = undefined;
  }
  function refresh() {
    for (const operation of pending.values()) if (!enabled(operation.action)) operation.cancel();
    for (const [action, expires] of missed)
      if (!enabled(action) || Date.now() >= expires) missed.delete(action);
    if (!missed.size) hide();
    return missed.size > 0;
  }
  function observe(button: Element, expected?: SocialAction) {
    pending.get(button)?.cancel();
    const before = toggle(button, site);
    if (!before || before.selected || (expected && before.action !== expected) || !enabled(before.action))
      return;
    const { action } = before;
    const page = win.location.href;
    const initial = captureCandidate(site, button);
    // 描画し直されたボタンだけを、押した場所・両隣・投稿URLが変わらない場合に追う。
    // リストが別の投稿を再利用した場合や同一の操作を特定できない場合は通知を作らない。
    const parent = button.parentElement;
    const left = button.previousElementSibling;
    const right = button.nextElementSibling;
    function control() {
      if (button.isConnected) return button.parentElement === parent ? button : undefined;
      if (!initial || !parent?.isConnected) return;
      const replacement = left ? left.nextElementSibling : parent.firstElementChild;
      if (
        !replacement?.matches(controls) ||
        replacement.parentElement !== parent ||
        replacement.nextElementSibling !== right ||
        replacement === right
      )
        return;
      if (captureCandidate(site, replacement) === initial) return replacement;
    }
    let timer: number | undefined;
    function cancel() {
      observer.disconnect();
      siblings.disconnect();
      win.clearTimeout(expire);
      win.clearTimeout(timer);
      pending.delete(button);
    }
    function selected() {
      if (!enabled(action) || page !== win.location.href) return false;
      const live = control();
      if (!live || (initial && captureCandidate(site, live) !== initial)) return false;
      const current = toggle(live, site);
      return current?.action === action && current.selected;
    }
    function check() {
      if (!selected()) {
        if (timer !== undefined) cancel();
        return;
      }
      // 通常の確定待ち（700ms）より長く待つ。操作直後の戻りや取り消しには反応しない。
      timer ??= win.setTimeout(() => {
        cancel();
        if (!selected()) return;
        const now = Date.now();
        missed.set(action, now + 10 * 60_000);
        if (now >= nextNotice) {
          nextNotice = now + 5 * 60_000;
          hide();
          dismiss = notify({
            action,
            candidate: () => (initial && selected() ? initial : undefined),
          });
        }
      }, 1600);
    }
    const observer = new win.MutationObserver(check);
    const expire = win.setTimeout(cancel, 8000);
    pending.set(button, { action, cancel, control });
    const siblings = new win.MutationObserver(() => {
      observer.disconnect();
      const live = control();
      if (live) observer.observe(live, attributes);
      check();
    });
    const attributes: MutationObserverInit = {
      attributes: true,
      attributeFilter: [
        'aria-pressed',
        'aria-checked',
        'aria-label',
        'title',
        'data-testid',
        'data-liked',
        'data-bookmarked',
        'data-clipped',
        'data-state',
      ],
    };
    observer.observe(button, attributes);
    if (initial && parent) siblings.observe(parent, { childList: true });
  }
  return {
    watch(target: Element, expected?: SocialAction) {
      // 診断で読み取れない要素があっても、本来の保存処理は続ける。
      try {
        const button = target.closest(controls);
        if (button) observe(button, expected);
      } catch {
        /* 通知のために別のボタンや投稿を推測しない。 */
      }
    },
    handled(element: Element, action: SocialAction) {
      // 保存処理がボタン内のアイコンや外枠を手掛かりにした場合も同じ操作として扱う。
      for (const [button, operation] of pending) {
        if (operation.action !== action) continue;
        const live = operation.control() ?? button;
        if (live.contains(element) || element.contains(live) || element === button) operation.cancel();
      }
      missed.delete(action);
      hide();
    },
    refresh,
    stop() {
      for (const operation of pending.values()) operation.cancel();
      missed.clear();
      hide();
    },
  };
}
