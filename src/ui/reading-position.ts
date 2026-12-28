import { openedProfile } from '../lib/profile-context';
import { articleAtOpen, readPosition, savePosition, type ReadingPoint } from '../lib/reading-position';
import type { Favorite } from '../lib/types';

// ヘッダーや添付画像の高さを記録しない。読む位置を上から約1/4の行に合わせる。
function readingLine(scroll: HTMLElement) {
  return scroll.getBoundingClientRect().top + scroll.clientHeight / 4;
}

function textOffset(body: HTMLElement, x: number, y: number) {
  const caret = document.caretPositionFromPoint?.(x, y);
  const range = caret ? null : document.caretRangeFromPoint?.(x, y);
  const at = caret?.offsetNode ?? range?.startContainer;
  if (!at || at.nodeType !== Node.TEXT_NODE || !body.contains(at)) return;
  let count = caret?.offset ?? range!.startOffset;
  const texts = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    if (node === at) return count;
    count += (node as Text).length;
  }
}

function textTop(body: HTMLElement, offset: number) {
  const texts = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const length = (node as Text).length;
    if (offset < length) {
      const range = document.createRange();
      range.setStart(node, offset);
      range.setEnd(node, offset + 1);
      const rect = range.getBoundingClientRect();
      if (rect.height) return rect.top + rect.height / 2;
      return;
    }
    offset -= length;
  }
}

function measure(pane: HTMLElement, scroll: HTMLElement): ReadingPoint | null | undefined {
  if (scroll.scrollTop < 2) return null;
  const y = readingLine(scroll);
  for (const part of ['memo', 'article'] as const) {
    const body = pane.querySelector<HTMLElement>('[data-reading-part="' + part + '"]');
    if (!body) continue;
    const rect = body.getBoundingClientRect();
    if (!rect.height || y < rect.top || y >= rect.bottom) continue;
    const character = textOffset(body, rect.left + rect.width / 3, y);
    return { part, character, fraction: (y - rect.top) / rect.height };
  }
  // タグ、関連カードなどの上では直前の読書位置を維持する。
}

function restore(
  pane: HTMLElement,
  scroll: HTMLElement,
  point: ReadingPoint,
  signal: AbortSignal,
  aligned: () => void,
) {
  function align() {
    const body = pane.querySelector<HTMLElement>('[data-reading-part="' + point.part + '"]');
    if (!body || !body.isConnected) return false;
    const box = body.getBoundingClientRect();
    if (!box.height) return false;
    const line = point.character === undefined ? undefined : textTop(body, point.character);
    scroll.scrollTop += (line ?? box.top + point.fraction * box.height) - readingLine(scroll);
    aligned();
    return true;
  }
  if (align() || point.part !== 'article') return;
  const article = pane.querySelector<HTMLDetailsElement>('details[data-reading-article]');
  if (!article) return;
  // 保存記事は開いたときにだけ展開される。読み込み中に利用者が移動したら追いかけない。
  const observer = new MutationObserver(() => {
    if (!article.open || align() || article.dataset.readingFailed) observer.disconnect();
  });
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  observer.observe(article, {
    attributes: true,
    subtree: true,
    attributeFilter: ['data-reading-part', 'data-reading-failed', 'open'],
  });
  article.open = true;
}

// 戻る・進むではカード詳細の訪問履歴を優先。新しく開いたときだけ端末の位置を読む。
export function readingSession(box: HTMLDialogElement) {
  let finish: (() => void) | undefined;
  function stop() {
    finish?.();
    finish = undefined;
  }
  box.addEventListener('close', stop, { once: true });
  function start(post: Favorite, pane: HTMLElement, scroll: HTMLElement, firstVisit: boolean) {
    stop();
    const hasArticle = !!pane.querySelector('[data-reading-article]');
    if (!post.memo && !hasArticle) return;
    const owner = openedProfile();
    const opened = hasArticle ? articleAtOpen(post.id).catch(() => null) : undefined;
    const control = new AbortController();
    const options = { signal: control.signal };
    const restoring = new AbortController();
    const cancel = () => restoring.abort();
    const active = () =>
      !control.signal.aborted && openedProfile() === owner && box.open && box.contains(pane);
    let card = post;
    let lastScroll = scroll.scrollTop;
    let pending: ReadingPoint | null | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frame = 0;

    async function persist(position: ReadingPoint | null) {
      const article = position?.part === 'article' ? await opened : undefined;
      if (article !== null && owner === openedProfile()) await savePosition(card, position, article);
    }
    function flush() {
      clearTimeout(timer);
      if (pending !== undefined) void persist(pending).catch(() => {});
      pending = undefined;
    }
    function sample() {
      frame = 0;
      if (!active() || !card.daily?.resume) return;
      const position = measure(pane, scroll);
      if (position === undefined) return;
      pending = position;
      clearTimeout(timer);
      timer = setTimeout(flush, 900);
    }
    function onScroll() {
      if (!active() || !card.daily?.resume || lastScroll === scroll.scrollTop) return;
      cancel();
      lastScroll = scroll.scrollTop;
      if (frame) return;
      frame = requestAnimationFrame(sample);
    }
    for (const event of ['wheel', 'pointerdown', 'touchstart', 'keydown'])
      box.addEventListener(event, cancel, { ...options, passive: true });
    pane.addEventListener(
      'truefav-daily-change',
      (event) => {
        cancel();
        const update = (event as CustomEvent<Pick<Favorite, 'id' | 'daily' | 'updatedAt' | 'savedAt'>>)
          .detail;
        if (update.id !== card.id || update.savedAt !== card.savedAt) return;
        if (update.daily?.resume !== card.daily?.resume) pending = undefined;
        card = { ...card, ...update };
      },
      options,
    );
    scroll.addEventListener('scroll', onScroll, { ...options, passive: true });
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) flush();
      },
      options,
    );
    window.addEventListener('pagehide', flush, options);
    finish = () => {
      if (frame) {
        cancelAnimationFrame(frame);
        sample();
      }
      cancel();
      control.abort();
      flush();
    };
    if (firstVisit && card.daily?.resume) {
      void readPosition(card)
        .then((point) => {
          if (point && active() && !restoring.signal.aborted)
            restore(pane, scroll, point, restoring.signal, () => {
              // 復元に伴う scroll は保存しない。直後に先頭へ戻した場合も確実に検出する。
              lastScroll = scroll.scrollTop;
            });
        })
        .catch(() => {});
    }
  }
  return { start, stop };
}
