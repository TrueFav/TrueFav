import type { CapturedPost } from '../../lib/types';
import type { CaptureHooks } from '../capture';
import { extractPost, isPrimaryElement, postIdentity, primaryElements } from './extract';

const controls = {
  like: '[data-testid="like"],[data-testid="unlike"]',
  bookmark: '[data-testid="bookmark"],[data-testid="removeBookmark"],[data-testid="unbookmark"]',
};
type Action = keyof typeof controls;

function selected(button: Element, action: Action) {
  return button.getAttribute('data-testid') !== action || button.getAttribute('aria-pressed') === 'true';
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
    const button = target?.closest(controls.like + ',' + controls.bookmark);
    const article = button?.closest('[data-testid="tweet"]');
    if (!button || !article || !isPrimaryElement(button, article)) return;
    if (button.closest('[disabled],[aria-disabled="true"],[hidden],[aria-hidden="true"]')) return;

    const action = button.matches(controls.like) ? 'like' : 'bookmark';
    if (!enabled(action)) return;

    const id = postIdentity(article)?.id;
    if (!id) return;

    // 同じ操作が続いたときは前回の監視を止める。選択済みなら今回のクリックは取り消し。
    const key = id + ':' + action;
    pending.get(key)?.();
    if (selected(button, action) || primaryElements(article, controls[action]).length !== 1) return;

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
          isPrimaryElement(button, article) && button.matches(controls[action]) && selected(button, action)
        );
      const candidates = primaryElements(article, controls[action]);
      return candidates.length === 1 && selected(candidates[0], action);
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
      attributeFilter: ['data-testid', 'aria-pressed'],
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
