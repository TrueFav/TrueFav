import { artworkCovers } from '../integrations/artwork';
import { cardHeading } from '../lib/card-heading';
import { uiText } from '../lib/i18n';
import { noteOutgoing } from '../lib/note-backlinks';
import { isNoteUrl } from '../lib/note-url';
import { isPixivWorkBookmark } from '../lib/pixiv';
import type { Favorite } from '../lib/types';
import { incomingCards } from './card-detail-relations';
import { createCardList } from './card-list';
import { releaseCardImages, retainCovers } from './card-media';
import type { createCardPins } from './card-pins';
import { releaseCardText } from './card-text';
import type { createCards } from './cards';
import { button, el } from './elements';
import { refreshFileThumbnail } from './file-preview';
import { orderButton } from './pin-order';
import { isDemo, library, selected } from './library-state';
import { noteIndex } from './markdown-view';
import { setBrowseResults } from './card-browse';

// 検索結果とページ送りで同じ一覧を更新し、編集中のフォームや画像を再利用する。
export function createLibraryGrid(
  grid: HTMLElement,
  cardPins: Pick<ReturnType<typeof createCardPins>, 'has' | 'pinned' | 'order'>,
  postCard: ReturnType<typeof createCards>,
  badgeKey: (post: Favorite) => string,
) {
  const emptyArea = el('div', 'empty-area');
  const loadMoreArea = el('div', 'load-more-area');
  const resultLabel = el('p', 'result-label');
  resultLabel.setAttribute('aria-live', 'polite');
  let pageLimit = 60;
  let previousQuery = '';
  let clearExpanded = false;
  let lastSource: Favorite[] | undefined;
  let ordered: Favorite[] = [];
  const { beginDraw, capture, row } = createCardList(grid, (row, replacing) => {
    const retained = replacing ? retainCovers(row) : undefined;
    releaseCardImages(row);
    releaseCardText(row, clearExpanded);
    return retained;
  });

  // 検索の一致箇所や他のメモからの参照は、カード自体が変わらなくても変化する。
  function viewKey(post: Favorite) {
    const note = isNoteUrl(post.url);
    const index = library.indexes.get(post.id);
    const revision = (item: Favorite) => [item.id, item.updatedAt, item.kind === 'bookmark' && item.title];
    return JSON.stringify([
      previousQuery,
      cardPins.pinned(post.id),
      cardPins.has(post.id),
      badgeKey(post),
      index && [index.length, index.truncated],
      library.bodyHits.get(post.id)?.excerpt,
      library.relations.get(post.id)?.length,
      note && incomingCards(post, library.posts).map(revision),
      post.memo?.includes('[') && noteOutgoing(post, noteIndex(library.posts)).map(revision),
      post.kind === 'bookmark' && isPixivWorkBookmark(post) && artworkCovers?.revision?.(),
    ]);
  }

  function showWaiting(label: string, provisional?: Favorite[]) {
    if (provisional) {
      setBrowseResults([]);
      // 一時的なファイル検索の結果を外す間も、カード自体に一致した動画は残せる。
      updateCards(cardPins.order(provisional), true);
    }
    resultLabel.textContent = label;
    loadMoreArea.replaceChildren();
    grid.setAttribute('aria-busy', 'true');
  }

  function showMatches(matches: Favorite[], queryKey: string) {
    grid.removeAttribute('aria-busy');
    // 絞り込みや並び順を変えたら先頭の60件に戻す。選択操作では表示件数を保つ。
    clearExpanded = queryKey !== previousQuery;
    if (clearExpanded) {
      pageLimit = 60;
      previousQuery = queryKey;
    }
    const visible = cardPins.order(matches);
    ordered = visible;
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
    updateCards(visible, !clearExpanded);
    renderPagination(visible);
  }

  function updateCards(visible: Favorite[], keepPosition: boolean) {
    // カードを並べ直しても、編集中のメモにそのまま入力できるようにする。
    const focusedMemo = grid.querySelector<HTMLTextAreaElement>('.memo-editor textarea:focus');
    const task = grid.querySelector<HTMLInputElement>('.markdown-task input[data-task-offset]:focus');
    const taskBody = task?.closest('.markdown-body')?.id;
    const draw = beginDraw(keepPosition);
    pageLimit = draw.extendLimit(visible, pageLimit, 60);
    emptyArea.replaceChildren();
    let pins = 0;
    for (const post of visible.slice(0, pageLimit)) {
      const row = draw.rowFor(post, viewKey(post), (preserved, retained) => {
        try {
          return postCard(post, false, retained, preserved);
        } finally {
          retained?.release();
        }
      });
      if (lastSource !== library.posts && row.isConnected) refreshFileThumbnail(row);
      const checked = selected.has(post.id);
      if (row.classList.contains('selected') !== checked) {
        row.classList.toggle('selected', checked);
        const input = row.querySelector<HTMLInputElement>('.card-checkbox input');
        if (input) input.checked = checked;
      }
      if (cardPins.has(post.id)) pins++;
      draw.rows.push(row);
    }
    // 複数のピンだけ先に横方向へ並べる。既存の段からプレーヤーを取り外さない。
    const container =
      pins > 1 && (grid.querySelector<HTMLElement>('.pinned-cards') ?? el('div', 'pinned-cards'));
    draw.show(container ? { container, count: pins } : undefined);
    lastSource = library.posts;
    clearExpanded = false;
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
            pageLimit += 60;
            updateCards(visible, false);
            renderPagination(visible);
          },
          'plus',
        ),
      );
    }
  }

  function extend(limit: number) {
    if (pageLimit >= limit) return;
    pageLimit = limit;
    updateCards(ordered, false);
    renderPagination(ordered);
  }

  const position = { capture, row, extend, pageSize: 60, items: () => ordered };
  return { resultLabel, emptyArea, loadMoreArea, showWaiting, showMatches, position };
}
