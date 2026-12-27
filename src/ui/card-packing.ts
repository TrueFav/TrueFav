// カード本体や再生中のフレームは移動しない。CSS Grid に必要な高さだけを知らせると、
// 保存順に左上から、空いた列の一番上へ配置される。見出しは通常の全幅行のままにする。
export function cardPacking(grid: HTMLElement) {
  if (typeof ResizeObserver === 'undefined' || typeof MutationObserver === 'undefined') return () => {};

  const rowHeight = 4;
  // 小さい列をまたいで表示する必要のあるプレーヤー用。指定値ではなく実際の列幅を見る。
  let lastWidth = 0;
  function measureColumns() {
    const style = getComputedStyle(grid);
    const columns = style.gridTemplateColumns.split(' ');
    const narrow = style.display === 'grid' && parseFloat(columns[0]) < 210;
    grid.toggleAttribute('data-narrow', narrow);
    grid.toggleAttribute('data-pair', narrow && columns.length > 1);
  }
  const width = new ResizeObserver(([entry]) => {
    if (lastWidth === entry.contentRect.width) return;
    lastWidth = entry.contentRect.width;
    measureColumns();
  });
  const watched = new Set<HTMLElement>();
  const sizes = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const card = entry.target as HTMLElement;
      if (!watched.has(card)) continue;
      const height = entry.borderBoxSize?.[0]?.blockSize ?? card.offsetHeight;
      if (height) card.style.setProperty('--card-rows', String(Math.ceil(height / rowHeight)));
    }
  });

  // ピン留めのまとまりも監視する。メモの入力、画像の読み込みなど、
  // カードの内部だけが変わるときは上のサイズ通知だけで足りる。
  const changes = new MutationObserver(refresh);
  function refresh() {
    changes.disconnect();
    changes.observe(grid, { childList: true });
    const pins = grid.querySelector(':scope > .pinned-cards');
    if (pins) changes.observe(pins, { childList: true });
    const cards = new Set(
      grid.querySelectorAll<HTMLElement>(':scope > article, :scope > .pinned-cards > article'),
    );
    for (const card of watched) {
      if (!cards.has(card)) {
        sizes.unobserve(card);
        watched.delete(card);
        card.style.removeProperty('--card-rows');
      }
    }
    for (const card of cards) {
      if (watched.has(card)) continue;
      watched.add(card);
      sizes.observe(card, { box: 'border-box' });
    }
  }

  return (active: boolean) => {
    if (grid.hasAttribute('data-packed') === active) {
      if (active) measureColumns();
      return;
    }
    grid.toggleAttribute('data-packed', active);
    if (active) {
      grid.style.setProperty('--card-row-height', rowHeight + 'px');
      width.observe(grid);
      measureColumns();
      refresh();
    } else {
      changes.disconnect();
      sizes.disconnect();
      width.disconnect();
      grid.removeAttribute('data-narrow');
      grid.removeAttribute('data-pair');
      for (const card of watched) card.style.removeProperty('--card-rows');
      watched.clear();
      grid.style.removeProperty('--card-row-height');
    }
  };
}
