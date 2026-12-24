import { cardBrowseOrder, swipeDirection } from '../lib/card-browse';
import { browseLabel } from '../lib/card-browse-labels';
import { detailTarget } from '../lib/card-detail-target';
import { openedProfile } from '../lib/profile-context';
import { recordRecentCard } from '../lib/recent-cards';
import type { Favorite } from '../lib/types';
import { pageFor, type Page } from './card-detail-position';
import { button, el } from './elements';
import { isDemo, library } from './library-state';
import './styles/card-browse.css';

let results: readonly Favorite[] = [];
let owner: ReturnType<typeof openedProfile>;
export function setBrowseResults(ordered: readonly Favorite[]) {
  owner = openedProfile();
  results = ordered;
}

type Direction = 'previous' | 'next';
const interactive =
  'input, textarea, select, [contenteditable], [role="slider"], [role="combobox"], video, audio';

// 戻る・進むはリンクの履歴、前後のカードは検索結果。編集時はキーとスワイプを奪わない。
export function cardBrowser(box: HTMLDialogElement, visit: (page: Page) => void) {
  const profile = openedProfile();
  const neighbors = cardBrowseOrder(owner === profile ? results : []);
  const positions = new Map<string, Page>();
  let shown: Favorite | undefined;
  let last: string | undefined;
  const nav = el('div', 'browse-cards');
  const count = el('span', 'browse-count');
  count.setAttribute('role', 'status');
  function control(direction: Direction, arrow: string) {
    const text = browseLabel[direction]();
    const item = button(text, 'button secondary browse-' + direction, () => move(direction), 'chevron');
    item.title = text + (direction === 'previous' ? ' (←)' : ' (→)');
    item.setAttribute('aria-keyshortcuts', arrow);
    return item;
  }
  const previous = control('previous', 'ArrowLeft');
  const next = control('next', 'ArrowRight');
  nav.append(previous, count, next);

  function move(direction: Direction) {
    if (!shown || !nav.isConnected || !box.open || profile !== openedProfile() || library.loadFailed) return;
    const target = neighbors(shown, library.posts)?.[direction];
    if (!target || !detailTarget(library.posts, target)) return;
    const known = positions.get(target.id);
    visit(known?.savedAt === target.savedAt ? { ...known } : pageFor(target));
  }

  box.addEventListener('keydown', (event) => {
    if (
      !nav.isConnected ||
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.shiftKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.repeat
    )
      return;
    if (event.target instanceof Element && event.target.closest(interactive + ',pre,table,[role="tablist"]'))
      return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    move(event.key === 'ArrowLeft' ? 'previous' : 'next');
  });

  // 表やコードの横スクロール、長押し選択、ピンチ、端からのOS操作は優先する。
  let start: { x: number; y: number; time: number } | undefined;
  box.addEventListener(
    'touchstart',
    (event) => {
      start = undefined;
      if (!nav.isConnected || event.touches.length !== 1 || !(event.target instanceof Element)) return;
      const touch = event.touches[0];
      if (
        touch.clientX < 28 ||
        innerWidth - touch.clientX < 28 ||
        event.target.closest(interactive + ',button,a,summary,pre,table,img')
      )
        return;
      for (let node: Element | null = event.target; node && node !== box; node = node.parentElement) {
        if (node.scrollWidth > node.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(node).overflowX))
          return;
      }
      start = { x: touch.clientX, y: touch.clientY, time: event.timeStamp };
    },
    { passive: true },
  );
  box.addEventListener('touchcancel', () => {
    start = undefined;
  });
  box.addEventListener(
    'touchend',
    (event) => {
      const from = start;
      start = undefined;
      if (
        !from ||
        event.touches.length ||
        event.changedTouches.length !== 1 ||
        window.getSelection()?.toString()
      )
        return;
      const touch = event.changedTouches[0];
      const direction = swipeDirection(
        touch.clientX - from.x,
        touch.clientY - from.y,
        event.timeStamp - from.time,
      );
      if (direction) move(direction);
    },
    { passive: true },
  );

  return {
    remember(page: Page) {
      if (!page.id || !shown) return;
      positions.delete(page.id);
      positions.set(page.id, { ...page });
      if (positions.size > 64) positions.delete(positions.keys().next().value!);
    },
    read(card: Favorite) {
      shown = card;
      if (!isDemo && last !== card.id && profile === openedProfile()) {
        last = card.id;
        // 履歴の記録失敗でカードの閲覧や編集は止めない。
        void recordRecentCard(card).catch(() => {});
      }
      const adjacent = neighbors(card, library.posts);
      if (!adjacent) return;
      count.textContent = adjacent.position + ' / ' + adjacent.total;
      previous.disabled = !adjacent.previous;
      next.disabled = !adjacent.next;
      return nav;
    },
  };
}
