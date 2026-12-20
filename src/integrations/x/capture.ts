import type { CapturedPost } from '../../lib/types';
import type { CaptureHooks } from '../capture';
import {
  extractPost,
  hasTweetMarkers,
  insidePostSection,
  isPrimaryElement,
  postIdentity,
  primaryElements,
  TWEET,
} from './extract';

const controls = {
  like: '[data-testid="like"],[data-testid="unlike"]',
  bookmark: '[data-testid="bookmark"],[data-testid="removeBookmark"],[data-testid="unbookmark"]',
};
type Action = keyof typeof controls;
const known = controls.like + ',' + controls.bookmark;
const control =
  known + ',button[aria-label],[role="button"][aria-label],[data-engagement-action] button[aria-pressed]';

// 操作名はボタンの読み上げ用ラベルだけで調べる。件数や「いいね」の文字が本文に
// 含まれても反応せず、件数が増えただけでは選択済みと判定しない。
function labelState(button: Element): { action: Action; selected: boolean } | undefined {
  const label = (button.getAttribute('aria-label') ?? '')
    .trim()
    .replace(/^[\d.,万億]+\s*件の(?:いいね|ブックマーク)。\s*/, '')
    .replace(/^[\d.,KM]+\s+(?:likes?|bookmarks?)\.\s*/i, '');
  if (/^(?:いいね(?:する)?|like)$/i.test(label)) return { action: 'like', selected: false };
  if (/^(?:いいね(?:済み|を取り消す|を取り消し|を解除)|unlike)$/i.test(label))
    return { action: 'like', selected: true };
  if (/^(?:ブックマーク(?:する|に追加)?|bookmark)$/i.test(label))
    return { action: 'bookmark', selected: false };
  if (/^(?:ブックマーク(?:に追加済み|済み|を解除|から削除)|remove bookmark|bookmarked)$/i.test(label))
    return { action: 'bookmark', selected: true };
  if (/^[\d.,万億]+\s*件のいいね$/.test(label) && button.hasAttribute('aria-pressed'))
    return { action: 'like', selected: button.getAttribute('aria-pressed') === 'true' };
}

function actionOf(button: Element) {
  if (button.matches(controls.like)) return 'like';
  if (button.matches(controls.bookmark)) return 'bookmark';
  // 元の操作ボタンを内包する要素やメニューは重複して数えない。
  if (button.closest(known + ',a,[role="menu"],[data-testid="tweetText"]') || button.querySelector(known))
    return;
  // 新しいXはボタンの親に操作名があり、選択状態はボタン自身にある。
  // 表示言語や件数に左右されないように、明示された操作を優先する。
  const slot = button.closest('[data-engagement-action]');
  if (slot) {
    const action = slot.getAttribute('data-engagement-action');
    if (action !== 'like' && action !== 'bookmark') return;
    if (button.matches('button[aria-pressed]') && slot.closest(TWEET) === button.closest(TWEET))
      return action;
  }
  return labelState(button)?.action;
}

function selected(button: Element, action: Action) {
  if (button.matches(controls[action]) && button.getAttribute('data-testid') !== action) return true;
  if (button.matches('[aria-pressed="true"],[aria-checked="true"]')) return true;
  if (button.matches('[aria-pressed="false"],[aria-checked="false"]')) return false;
  const state = labelState(button);
  return state?.action === action && state.selected;
}

// 同じ投稿に表示幅別のボタンが残っても、隠れている複製を別の操作として数えない。
function visible(button: Element) {
  if (button.closest('[hidden],[aria-hidden="true"],[inert]')) return false;
  return button.checkVisibility?.({ visibilityProperty: true }) ?? true;
}

function candidates(article: Element, action: Action) {
  return primaryElements(article, control).filter((button) => actionOf(button) === action && visible(button));
}

/** X の操作を監視し、同じ投稿のボタンが選択されたままになったら保存する。 */
export function startCapture(document: Document, hooks: CaptureHooks, settleMs = 700): () => void {
  const window = document.defaultView!;

  // pending は選択が確定するまでの監視、inFlight は保存中の重複送信を防ぐための記録。
  const pending = new Map<string, () => void>();
  const inFlight = new Set<string>();
  let stopped = false;

  function enabled(action: Action) {
    const settings = hooks.settings();
    return !stopped && settings.captureEnabled && settings.actions.includes(action);
  }

  async function persist(snapshot: CapturedPost, anchor: Element, action: Action) {
    const key = snapshot.id + ':' + action;
    if (!enabled(action) || inFlight.has(key)) return;
    inFlight.add(key);

    try {
      const post = await hooks.save(snapshot);
      if (enabled(action)) hooks.saved(post, anchor, hooks.settings().tagPromptEnabled);
    } catch (error) {
      if (enabled(action)) hooks.failed(error, () => persist(snapshot, anchor, action), anchor);
    } finally {
      inFlight.delete(key);
    }
  }

  const onClick = (event: MouseEvent) => {
    // サイトのスクリプトによるクリックや主ボタン以外の操作では、投稿の内容を読み取らない。
    if (stopped || !event.isTrusted || event.button !== 0 || !hooks.settings().captureEnabled) return;

    const target = event.target instanceof window.Element ? event.target : null;
    const button = target?.closest(known) ?? target?.closest(control);
    const article = button?.closest(TWEET);
    if (!button || !article || !isPrimaryElement(button, article)) return;
    if (button.closest('[disabled],[aria-disabled="true"]') || !visible(button)) return;

    const action = actionOf(button);
    if (!action || !enabled(action)) return;
    if (!hasTweetMarkers(article)) {
      const group = button.closest('[role="group"]');
      if (
        !group ||
        !article.contains(group) ||
        insidePostSection(button, article, 'a,[role="menu"],[dir="auto"][lang]')
      )
        return;
    }

    const id = postIdentity(article)?.id;
    if (!id) return;

    // 同じ操作が続いたときは前回の監視を止める。選択済みなら今回のクリックは取り消し。
    const key = id + ':' + action;
    pending.get(key)?.();
    if (selected(button, action) || candidates(article, action).length !== 1) return;

    // X が画面を描き直す前に、クリックした時点の投稿を控えておく。
    const snapshot = extractPost(article, action);
    if (!snapshot) return;

    watchSelection(article, button, action, snapshot, key);
  };

  function watchSelection(
    article: Element,
    button: Element,
    action: Action,
    snapshot: CapturedPost,
    key: string,
  ) {
    let stableTimer: ReturnType<typeof setTimeout> | undefined;
    let timeout: ReturnType<typeof setTimeout>;
    let done = false;

    const cleanup = () => {
      if (done) return;
      done = true;
      observer.disconnect();
      clearTimeout(timeout);
      clearTimeout(stableTimer);
      pending.delete(key);
    };

    // スクロールで記事要素が再利用されたり、ボタン自体が再作成されたりする。
    const sameArticle = () => article.isConnected && postIdentity(article)?.id === snapshot.id;
    const isSelected = () => {
      // 別のボタンが選択済みになっても、押したボタンの成功とは限らない。
      // 再描画で要素が入れ替わった場合は、同じ投稿の候補が1個だけのときに限る。
      if (button.isConnected)
        return (
          isPrimaryElement(button, article) &&
          visible(button) &&
          actionOf(button) === action &&
          selected(button, action)
        );
      const available = candidates(article, action);
      return available.length === 1 && selected(available[0], action);
    };

    const check = () => {
      if (!sameArticle() || !enabled(action)) {
        cleanup();
        return;
      }

      if (!isSelected()) {
        clearTimeout(stableTimer);
        stableTimer = undefined;
        return;
      }

      // 選択が一定時間続いたら保存する。表示が更新されるたびにタイマーを設定し直すと、保存が遅れる。
      if (stableTimer) return;
      stableTimer = setTimeout(() => {
        if (sameArticle() && isSelected() && enabled(action)) {
          cleanup();
          void persist(snapshot, button, action);
        } else {
          cleanup();
        }
      }, settleMs);
    };

    const observer = new window.MutationObserver(check);
    observer.observe(article, {
      subtree: true,
      attributes: true,
      childList: true,
      attributeFilter: [
        'data-testid',
        'data-engagement-action',
        'aria-label',
        'aria-pressed',
        'aria-checked',
        'hidden',
        'aria-hidden',
        'inert',
      ],
    });

    timeout = setTimeout(cleanup, 8000);
    pending.set(key, cleanup);

    // このリスナーは X の処理より先に呼ばれる。最初の状態確認もクリック処理後に行う。
    queueMicrotask(check);
  }

  document.addEventListener('click', onClick, true);

  return () => {
    stopped = true;
    document.removeEventListener('click', onClick, true);
    for (const cleanup of pending.values()) cleanup();
  };
}
