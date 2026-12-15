import { isManualOnlyUrl } from '../lib/domain-tags';
import { networkForOrigin, socialLink, type SocialAction, type SocialNetwork } from '../lib/social';
import type { Bookmark, Reviewable } from '../lib/types';
import { captureAdapters, type SocialIntent } from '../integrations/capture';
import { pressed, successNotice } from './social-controls';
import { cardPublication } from './publication';

// サイト側の構造が変わって判定できない場合は、その操作を見送る。
// 保存エラーはここに含めず、従来どおり利用者が再試行できるようにする。
function detect<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    console.warn('TrueFav: SNSの操作を判定できませんでした。');
  }
}

export function socialTarget(
  target: Element,
  menuUrl?: string,
  hint?: SocialNetwork,
): SocialIntent | undefined {
  const { origin } = target.ownerDocument.location;
  if (isManualOnlyUrl(origin)) return;

  const network = networkForOrigin(origin, hint);
  const adapter = network && captureAdapters[network];
  if (adapter) return detect(() => adapter.target(target, menuUrl));
}

interface SocialHooks {
  enabled?(action: SocialAction): boolean;
  save(url: string, action: SocialAction, postedAt?: string): Promise<Reviewable<Bookmark>>;
  saved(page: Reviewable<Bookmark>, anchor: Element): void;
  failed(error: unknown, retry: () => Promise<void>, anchor: Element): void;
}

// クリックで保存候補を決め、ボタンの変化や成功通知を確認してから保存する。
export function startSocialCapture(document: Document, hooks: SocialHooks, hint?: SocialNetwork) {
  const win = document.defaultView!;
  if (isManualOnlyUrl(win.location.origin)) return () => {};

  // 独自ドメインは利用者が有効にしたサービスに限る。登録のないサイトでは監視を開始しない。
  const network = networkForOrigin(win.location.origin, hint);
  const adapter = network && captureAdapters[network];
  if (!adapter) return () => {};
  const { inMenu } = adapter;

  const pendingNotices = new Map<SocialAction, MutationObserver>();
  const pending = new Map<Element, () => void>();
  let stopped = false;
  let menu: { url: string; until: number } | undefined;
  const enabled = (action: SocialAction) => !stopped && (hooks.enabled?.(action) ?? true);

  async function persist(url: string, action: SocialAction, element: Element, postedAt?: string) {
    if (!enabled(action)) return;
    try {
      const page = await hooks.save(url, action, postedAt);
      if (enabled(action)) hooks.saved(page, element);
    } catch (error) {
      if (enabled(action)) hooks.failed(error, () => persist(url, action, element, postedAt), element);
    }
  }

  function saveSelection(url: string, action: SocialAction, element: Element) {
    if (!enabled(action)) return;
    const postedAt = detect(() => cardPublication(element, url, network));
    void persist(url, action, element, postedAt);
  }

  // 投稿の外に開くメニューなど、クリックの監視だけで足りない場合に使う。
  const stopBookmarks = detect(() =>
    adapter.watchBookmarks?.(
      document,
      (url, element) => saveSelection(url, 'bookmark', element),
      () => enabled('bookmark'),
    ),
  );

  function click(event: MouseEvent) {
    if (!event.isTrusted || event.button !== 0 || !(event.target instanceof win.Element)) return;

    const now = Date.now();
    const elementClicked = event.target;
    const target = socialTarget(elementClicked, menu && now < menu.until ? menu.url : undefined, network);
    if (!target) {
      if (menu && !detect(() => inMenu?.(elementClicked))) menu = undefined;
      return;
    }

    const { url, action, element, active } = target;
    pending.get(element)?.();
    if (target.menu) menu = { url, until: Date.now() + 60_000 };
    else if (action === 'like') menu = undefined;
    if (!enabled(action)) return;

    // 標準のチェックボックスだけは click を受け取る前に状態が切り替わる。
    const isNativeCheckbox = element.matches('input[type="checkbox"]');
    const selected = detect(active);
    if (selected === undefined || (isNativeCheckbox ? !selected : selected)) return;

    // 「保存」メニューを開いただけの段階では記録しない。
    if (target.menu && pressed(element) === undefined) return;
    watchSelection(target);
  }

  function watchSelection(target: SocialIntent) {
    const { url, action, element, active } = target;

    // 成功通知を根拠にできるのは直近の操作だけ。各ボタンの状態は別々に監視する。
    if (target.notice) pendingNotices.get(action)?.disconnect();
    let confirmed = false;
    const applied = () => confirmed || detect(active);
    let timer: number | undefined;

    const cancel = () => {
      observer.disconnect();
      noticeObserver?.disconnect();
      if (pendingNotices.get(action) === noticeObserver) pendingNotices.delete(action);
      win.clearTimeout(timeout);
      win.clearTimeout(timer);
      pending.delete(element);
    };

    const samePage =
      target.current ?? (() => socialLink(win.location.origin, win.location.href, network) === url);

    const saveIfStable = () => {
      cancel();
      if (!enabled(action) || !detect(samePage) || !applied()) return;

      // 選択後にメニューごと消えるチェック項目は、DOM から外れていても有効。
      if (!confirmed && !element.isConnected && !(action !== 'like' && pressed(element) !== undefined))
        return;
      saveSelection(url, action, element);
    };

    const check = () => {
      if (!enabled(action) || !detect(samePage)) {
        cancel();
        return;
      }

      const selected = applied();
      if (selected === undefined) {
        cancel();
        return;
      }

      if (!selected) {
        win.clearTimeout(timer);
        timer = undefined;
        return;
      }

      // サイト側の処理で元に戻る場合に備えて、押下状態が続いてから保存する。
      timer ??= win.setTimeout(saveIfStable, 700);
    };

    const observer = new win.MutationObserver(check);

    // ニコニコではボタンの状態が変わらず、画面の別の場所に成功通知が出ることがある。
    const notice = target.notice;
    const noticeObserver =
      notice &&
      new win.MutationObserver((records) => {
        if (!successNotice(records, notice)) return;
        confirmed = true;
        noticeObserver?.disconnect();
        check();
      });
    if (noticeObserver) {
      pendingNotices.set(action, noticeObserver);
      noticeObserver.observe(element.ownerDocument.body, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    }

    const timeout = win.setTimeout(cancel, target.wait ?? 8000);
    pending.set(element, cancel);
    observer.observe(element, {
      attributes: true,
      childList: true,
      subtree: true,
      characterData: !!target.notice,
      attributeFilter: [
        'class',
        'aria-label',
        'aria-pressed',
        'aria-checked',
        'checked',
        'title',
        'fill',
        'disabled',
        'aria-disabled',
        'data-bookmarked',
        'data-liked',
        'data-clipped',
        'data-state',
        'data-active',
        'data-tooltip',
      ],
    });

    // 監視を始める前にボタンが切り替わった場合も拾えるよう、現在の状態を一度確認する。
    queueMicrotask(check);
  }

  document.addEventListener('click', click, true);

  return () => {
    if (stopped) return;
    stopped = true;
    if (stopBookmarks) detect(stopBookmarks);
    document.removeEventListener('click', click, true);
    for (const cancel of pending.values()) cancel();
  };
}
