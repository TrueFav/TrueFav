import { cardHeading } from '../lib/card-heading';
import { uiText } from '../lib/i18n';
import type { Favorite } from '../lib/types';
import { releaseCardImages, retainCovers, type RetainedCovers } from './card-media';
import type { createCardPins } from './card-pins';
import { releaseCardText } from './card-text';
import type { createCards } from './cards';
import { button, el } from './elements';
import { orderButton } from './pin-order';
import { isDemo } from './library-state';
import { setBrowseResults } from './card-browse';

// 検索結果の入れ替えとページの追加を分け、編集中のフォームや画像を再利用する。
export function createLibraryGrid(
  grid: HTMLElement,
  cardPins: Pick<ReturnType<typeof createCardPins>, 'has' | 'order'>,
  postCard: ReturnType<typeof createCards>,
) {
  const emptyArea = el('div', 'empty-area');
  const loadMoreArea = el('div', 'load-more-area');
  const resultLabel = el('p', 'result-label');
  resultLabel.setAttribute('aria-live', 'polite');
  let pageLimit = 60;
  let previousQuery = '';

  function showWaiting(label: string, clearPrevious: boolean) {
    if (clearPrevious) {
      setBrowseResults([]);
      releaseCardImages(grid);
      releaseCardText(grid, true);
      grid.replaceChildren();
      emptyArea.replaceChildren();
    }
    resultLabel.textContent = label;
    loadMoreArea.replaceChildren();
    grid.setAttribute('aria-busy', 'true');
  }

  function showMatches(matches: Favorite[], queryKey: string) {
    grid.removeAttribute('aria-busy');
    // 絞り込みや並び順を変えたら先頭の60件に戻す。選択操作では表示件数を保つ。
    releaseCardText(grid, queryKey !== previousQuery);
    if (queryKey !== previousQuery) {
      pageLimit = 60;
      previousQuery = queryKey;
    }
    const visible = cardPins.order(matches);
    setBrowseResults(visible);
    resultLabel.replaceChildren(
      el('strong', '', visible.length.toLocaleString()),
      document.createTextNode(uiText(' 件', visible.length === 1 ? ' result' : ' results')),
    );
    if (!isDemo && visible.length > 1 && cardPins.has(visible[1].id)) {
      resultLabel.append(
        orderButton('card', () =>
          visible
            .filter((post) => cardPins.has(post.id))
            .map((post) => ({
              id: post.id,
              label:
                post.kind === 'bookmark'
                  ? cardHeading(post).title
                  : post.author.name || post.text || post.url,
            })),
        ),
      );
    }
    grid.classList.toggle('demo-pair', isDemo && visible.length === 2);
    replaceCards(visible);
    renderPagination(visible);
  }

  function replaceCards(visible: Favorite[]) {
    // カードを並べ直しても、編集中のメモにそのまま入力できるようにする。
    const focusedMemo = grid.querySelector<HTMLTextAreaElement>('.memo-editor textarea:focus');
    const task = grid.querySelector<HTMLInputElement>('.markdown-task input[data-task-offset]:focus');
    const taskBody = task?.closest('.markdown-body')?.id;
    const retained = retainCovers(grid);
    try {
      releaseCardImages(grid);
      grid.replaceChildren();
      emptyArea.replaceChildren();
      appendCards(visible, 0, pageLimit, retained);
    } finally {
      retained.release();
    }
    if (focusedMemo?.isConnected) focusedMemo.focus({ preventScroll: true });
    // チェックの保存でカードを描き直しても、続けてSpaceやTabで操作できるようにする。
    if (task && taskBody) {
      const target = document
        .getElementById(taskBody)
        ?.querySelector<HTMLInputElement>(`input[data-task-offset="${Number(task.dataset.taskOffset)}"]`);
      if (target && target.getAttribute('aria-label') === task.getAttribute('aria-label'))
        target.focus({ preventScroll: true });
    }
  }

  function appendCards(visible: Favorite[], start: number, end: number, retained?: RetainedCovers) {
    // 通常の段組みでは先頭の数件が縦に並ぶため、複数のピンだけ先に横方向へ並べる。
    let pinned = grid.querySelector<HTMLElement>('.pinned-cards');
    if (!start && visible.length > 1 && cardPins.has(visible[1].id)) {
      pinned = el('div', 'pinned-cards');
      grid.append(pinned);
    }
    for (let i = start; i < Math.min(end, visible.length); i++) {
      const container = pinned && cardPins.has(visible[i].id) ? pinned : grid;
      container.append(postCard(visible[i], false, retained));
    }
  }

  function renderPagination(visible: Favorite[]) {
    const count = visible.length;
    loadMoreArea.replaceChildren();
    resultLabel.querySelector('.shown-count')?.remove();
    if (count > pageLimit) {
      resultLabel.append(el('span', 'shown-count', uiText('（{0}件を表示）', ' ({0} shown)', pageLimit)));
      loadMoreArea.append(
        button(
          uiText('さらに60件を表示', 'Show 60 more'),
          'button secondary',
          () => {
            // すでに並べたカードには触れず、同じ結果から次の60件だけを追加する。
            appendCards(visible, pageLimit, pageLimit + 60);
            pageLimit += 60;
            renderPagination(visible);
          },
          'plus',
        ),
      );
    }
  }

  return { resultLabel, emptyArea, loadMoreArea, showWaiting, showMatches };
}
