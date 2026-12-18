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
    // 「保存」ボタン自体が押下状態になっても、保存先が選ばれるまでは記録しない。
    if (target.menu) {
      menu = { url, until: now + 60_000 };
      return;
    }
    if (action === 'like') menu = undefined;

    // 描き直されたボタンで解除したときも、直前の保存待ちを取り消す。
    const parent = target.followReplacement ? element.parentElement : null;
    pending.get(parent ?? element)?.();
    if (!enabled(action)) return;

    // 標準のチェックボックスだけは click を受け取る前に状態が切り替わる。
    const isNativeCheckbox = element.matches('input[type="checkbox"]');
    const selected = detect(active);
    if (selected === undefined || (isNativeCheckbox ? !selected : selected)) return;

    watchSelection(target, parent);
  }

  function watchSelection(target: SocialIntent, parent: Element | null) {
    const { url, action, element } = target;

    // ボタンが置き換わったら、元の位置にある同じ作品・操作だけを引き継ぐ。
    const before = element.previousElementSibling;
    const after = element.nextElementSibling;
    function currentControl() {
      if (!parent) return target;
      if (!parent.isConnected) return;
      let button: Element | null = element;
      if (element.isConnected) {
        if (element.parentElement !== parent) return;
      } else {
        if (before && before.parentElement !== parent) return;
        button = before ? before.nextElementSibling : parent.firstElementChild;
        if (!button || button.nextElementSibling !== after) return;
      }

      // 同じボタンが別の作品に再利用された場合も除く。
      const replacement = socialTarget(button, undefined, network);
      if (replacement?.element === button && replacement.action === action && replacement.url === url)
        return replacement;
    }

    // 成功通知を根拠にできるのは直近の操作だけ。各ボタンの状態は別々に監視する。
    if (target.notice) pendingNotices.get(action)?.disconnect();
    let confirmed = false;
    let cancelled = false;
    let timer: number | undefined;

    const cancel = () => {
      cancelled = true;
      observer.disconnect();
      parent?.removeEventListener('transitionend', check);
      noticeObserver?.disconnect();
      if (pendingNotices.get(action) === noticeObserver) pendingNotices.delete(action);
      win.clearTimeout(timeout);
      win.clearTimeout(timer);
      pending.delete(parent ?? element);
    };

    const samePage =
      target.current ?? (() => socialLink(win.location.origin, win.location.href, network) === url);

    const saveIfStable = () => {
      cancel();
      if (!enabled(action) || !detect(samePage)) return;
      const control = detect(currentControl);
      if (!control || (!confirmed && !detect(control.active))) return;

      // 選択後にメニューが閉じることがある。選択状態を再確認できた項目は残す。
      const anchor = control.element;
      const menuItem = action !== 'like' && (target.watchRoot || pressed(anchor) !== undefined);
      if (!confirmed && !anchor.isConnected && !menuItem) return;
      saveSelection(url, action, anchor);
    };

    const check = () => {
      // 同じ操作の取り消し後でも、すでに予約したマイクロタスクは実行される。
      if (cancelled) return;
      if (!enabled(action) || !detect(samePage)) {
        cancel();
        return;
      }

      const selected = confirmed || detect(() => currentControl()?.active());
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

    // メニューが閉じてボタンに変化が残らない場合、直後の成功通知でも確認する。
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
    pending.set(parent ?? element, cancel);
    // 色の切り替えにアニメーションがあると、属性変更の直後はまだ元の色。
    parent?.addEventListener('transitionend', check);
    observer.observe(target.watchRoot ?? parent ?? element, {
      attributes: true,
      childList: true,
      subtree: true,
      characterData: !!target.notice || !!parent,
      attributeFilter: [
        'class',
        ...(parent ? ['style', 'color', 'hidden', 'data-illust-id', 'data-novel-id'] : []),
        'aria-label',
        'aria-pressed',
        'aria-checked',
        'aria-selected',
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
