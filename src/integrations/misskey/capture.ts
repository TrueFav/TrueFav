import { blocked } from '../../content/social-controls';
import { socialLink } from '../../lib/social';
import type { CaptureAdapter, SocialIntent } from '../capture';

const noteCard = 'article,[role="article"]';
const noteButton = 'button,[role="button"]';
const unrelated = 'blockquote,aside,.quote,.renote,[data-quote],[role="menu"]';

function misskeyUrl(article: Element) {
  const { origin } = article.ownerDocument.location;
  if (article.closest(unrelated)) return;

  // ラッパーの深さや相対・絶対 URL の違いには依存しない。本文や入れ子のノートは除外する。
  let url: string | undefined;
  for (const anchor of article.querySelectorAll<HTMLAnchorElement>('a[href*="/notes/"]')) {
    const part = anchor.closest('header,footer');
    if (!part || !article.contains(part) || anchor.closest(noteCard) !== article || anchor.closest(unrelated))
      continue;
    const candidate = socialLink(origin, anchor.href, 'misskey');
    if (!candidate || (url && candidate !== url)) return;
    url = candidate;
  }
  return url;
}

function reactionButton(article: Element) {
  // アイコンとボタンの間に要素があっても、同じフッターにある一つの操作だけを使う。
  let control: Element | undefined;
  for (const icon of article.querySelectorAll('.ti-plus,.ti-heart,.ti-minus,.ti-heart-filled')) {
    const button = icon.closest(noteButton);
    const footer = button?.closest('footer');
    if (
      !button ||
      !footer ||
      !article.contains(footer) ||
      button.closest(noteCard) !== article ||
      button.closest(unrelated)
    )
      continue;
    if (control && control !== button) return;
    control = button;
  }
  return control;
}

function misskeyTarget(target: Element): SocialIntent | undefined {
  const button = target.closest(noteButton);
  const article = button?.closest(noteCard);
  if (!button || !article || button.closest(blocked + ',' + unrelated)) return;
  const control = reactionButton(article);
  const footer = control?.closest('footer');
  if (!control || !footer || control.closest(blocked)) return;

  // 既存のリアクションを押した場合もフッターのボタンが更新される。
  const chip = button.parentElement;
  if (
    button !== control &&
    !(
      chip &&
      (chip.nextElementSibling === footer || chip.parentElement === footer) &&
      button.querySelector('span') &&
      button.matches('._button')
    )
  )
    return;

  const url = misskeyUrl(article);
  if (!url) return;

  return {
    url,
    element: control,
    action: 'like',
    followReplacement: true,
    wait: 45000,
    active: () => !!control.querySelector('.ti-minus,.ti-heart-filled'),
    current: () =>
      control.closest(noteCard) === article &&
      reactionButton(article) === control &&
      misskeyUrl(article) === url,
  };
}

// 別の通信は undefined、対象となる追加処理の失敗は false。この違いで監視を続けるか決める。
export function favoriteResult(entry: PerformanceResourceTiming, origin: string, since: number) {
  if (entry.name !== origin + '/api/notes/favorites/create' || entry.startTime < since) return;
  return entry.responseStatus === 204 || entry.responseStatus === 200;
}

// Misskey ではマウスを押すとノートの外にメニューが表示され、成功・失敗のどちらでも閉じる。
// お気に入り追加のステータスだけを確認する。通信本文やトークンは読み取らない。
export function watchMisskeyFavorites(
  doc: Document,
  saved: (url: string, element: Element) => void,
  enabled = () => true,
) {
  const win = doc.defaultView!;
  let menu: { article: Element; url: string; until: number } | undefined;
  let stopPending: (() => void) | undefined;

  const open = (event: MouseEvent) => {
    if (!enabled() || !event.isTrusted || !(event.target instanceof win.Element)) return;
    if (event.target.closest('[role="menu"]')) return;
    menu = undefined;

    const article = event.target.closest(noteCard);
    const button = event.target.closest(noteButton);
    if (
      !article ||
      event.target.closest(blocked + ',' + unrelated) ||
      (event.type !== 'contextmenu' &&
        (!button?.querySelector('.ti-dots') || button.closest('footer')?.closest(noteCard) !== article))
    )
      return;
    const url = misskeyUrl(article);
    if (url) menu = { article, url, until: Date.now() + 60000 };
  };

  const choose = (event: MouseEvent) => {
    if (
      !enabled() ||
      !menu ||
      !event.isTrusted ||
      event.button !== 0 ||
      !(event.target instanceof win.Element)
    )
      return;

    const item = event.target.closest('[role="menu"] [role="menuitem"]');
    if (!item) return;

    const { article, url, until } = menu;
    menu = undefined;
    if (
      Date.now() > until ||
      !item.querySelector('.ti-star') ||
      !article.isConnected ||
      misskeyUrl(article) !== url ||
      !win.PerformanceObserver
    )
      return;

    // 複数のノートで続けて操作したときは、最後に選んだノートについてだけ新しい通信を待つ。
    stopPending?.();
    const since = win.performance.now();
    const observer = new win.PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const success = favoriteResult(entry as PerformanceResourceTiming, win.location.origin, since);
        if (success === undefined) continue;
        stop();
        if (enabled() && success && article.isConnected && misskeyUrl(article) === url) saved(url, article);
        break;
      }
    });

    const timer = win.setTimeout(() => stop(), 10000);
    const stop = () => {
      observer.disconnect();
      win.clearTimeout(timer);
      stopPending = undefined;
    };

    stopPending = stop;
    observer.observe({ type: 'resource' });
  };

  doc.addEventListener('mousedown', open, true);
  doc.addEventListener('contextmenu', open, true);
  doc.addEventListener('click', choose, true);

  return () => {
    stopPending?.();
    doc.removeEventListener('mousedown', open, true);
    doc.removeEventListener('contextmenu', open, true);
    doc.removeEventListener('click', choose, true);
  };
}

export const misskey: CaptureAdapter = {
  target: misskeyTarget,
  cardSelector: noteCard,
  watchBookmarks: watchMisskeyFavorites,
};
