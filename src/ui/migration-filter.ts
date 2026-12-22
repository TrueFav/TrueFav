import { currentLanguage, uiText } from '../lib/i18n';
import { migrationSource } from '../integrations/migrations';
import type { MigrationSummary } from '../lib/migration';
import { button, el } from './elements';

const count = (n: number) => n.toLocaleString(currentLanguage());
const pageSize = 60;

function filterLabels(kind: MigrationSummary['kind']) {
  switch (migrationSource(kind).groupBy) {
    case 'files':
      return { title: uiText('取り込むファイル', 'Files to import') };
    case 'folders':
      return {
        title: uiText('取り込むフォルダー', 'Folders to import'),
        empty: uiText('フォルダーなし', 'No folder'),
        help: uiText(
          '各フォルダーの直下だけが対象です。子フォルダーは別に選べます。',
          'Each folder includes only its direct links. Select subfolders separately.',
        ),
      };
    case 'collections':
      return {
        title: uiText('取り込むコレクション', 'Collections to import'),
        empty: uiText('コレクションなし', 'No collection'),
        help: uiText(
          '各コレクションの直下だけが対象です。子コレクションは別に選べます。',
          'Each collection includes only its direct links. Select nested collections separately.',
        ),
      };
    case 'links':
      return {
        title: uiText('取り込むタグ', 'Link tags to include'),
        empty: uiText('タグなし', 'No tags'),
        help: uiText(
          '選んだタグのいずれかが付いたリンクを取り込みます。タグを引き継ぐ場合は、ほかのタグも残ります。',
          'Links matching any selected tag are included. Importing tags keeps their other tags too.',
        ),
      };
    case 'articles':
      return {
        title: uiText('取り込むタグ', 'Article tags to include'),
        empty: uiText('タグなし', 'No tags'),
        help: uiText(
          '選んだタグのいずれかが付いた記事を取り込みます。タグを引き継ぐ場合は、ほかのタグも残ります。',
          'Articles matching any selected tag are included. Importing tags keeps their other tags too.',
        ),
      };
    case 'notes':
      return {
        title: uiText('取り込むタグ', 'Tags to include'),
        empty: uiText('タグなし', 'No tags'),
        help: uiText(
          '選んだタグのいずれかが付いたメモを取り込みます。タグを引き継ぐ場合は、ほかのタグも残ります。',
          'Notes matching any selected tag are included. Importing tags keeps their other tags too.',
        ),
      };
  }
}

// 検索と選択は独立。絞り込みやページ移動で、画面外の選択を暗黙に変更しない。
export function migrationFilter(info: MigrationSummary, selected: Set<number>, changed: () => void) {
  const labels = filterLabels(info.kind);
  const box = el('fieldset', 'migration-filter');
  const selection = el('span', 'migration-selected');
  box.append(el('legend', '', labels.title));
  if (labels.help) box.append(el('p', 'migration-help', labels.help));

  const items = info.groups.map(({ id, names, count: size }) => ({
    id,
    size,
    name: names.length ? names.join(' › ') : (labels.empty ?? ''),
    ungrouped: !names.length,
  }));
  // 同名ファイルや、区切り文字を含む名前を表示上も区別する。
  const totals = new Map<string, number>();
  for (const item of items) totals.set(item.name, (totals.get(item.name) ?? 0) + 1);
  const order = new Map<string, number>();
  for (const item of items) {
    const total = totals.get(item.name)!;
    if (total < 2) continue;
    const n = (order.get(item.name) ?? 0) + 1;
    order.set(item.name, n);
    item.name += ' (' + count(n) + '/' + count(total) + ')';
  }
  let shown = items;
  let offset = 0;
  const tools = el('div', 'migration-tools');
  const select = button(uiText('全選択', 'Select all'), 'button small secondary migration-select-all', () => {
    for (const item of items) selected.add(item.id);
    update();
  });
  const clear = button(
    uiText('全解除', 'Clear selection'),
    'button small secondary migration-select-none',
    () => {
      selected.clear();
      update();
    },
  );
  tools.append(selection, select, clear);
  box.append(tools);

  const search = el('input', 'text-input migration-search');
  search.type = 'search';
  search.autocomplete = 'off';
  search.placeholder = uiText('名前を検索', 'Search by name');
  search.setAttribute('aria-label', search.placeholder);
  const results = el('label', 'migration-matches');
  const hiddenSelections = el('p', 'migration-help');
  hiddenSelections.hidden = true;
  hiddenSelections.setAttribute('role', 'status');
  const matches = el('input');
  matches.type = 'checkbox';
  const caption = el('span');
  results.append(matches, caption);
  results.hidden = true;
  if (items.length > 8) {
    box.append(search, results, hiddenSelections);
    search.addEventListener('input', () => {
      const query = search.value.trim().normalize('NFKC').toLowerCase();
      shown = query
        ? items.filter(({ name }) => name.normalize('NFKC').toLowerCase().includes(query))
        : items;
      offset = 0;
      render();
    });
    matches.addEventListener('change', () => {
      for (const { id } of shown) {
        if (matches.checked) selected.add(id);
        else selected.delete(id);
      }
      update();
    });
  }

  const list = el('div', 'migration-options');
  const pager = el('div', 'migration-pages');
  const prev = button(uiText('前へ', 'Previous page'), 'button secondary small', () => {
    offset -= pageSize;
    render();
  });
  const next = button(uiText('次へ', 'Next page'), 'button secondary small', () => {
    offset += pageSize;
    render();
  });
  const page = el('span');
  pager.append(prev, page, next);
  box.append(list, pager);

  function summary() {
    selection.textContent = uiText(
      '{1}件中{0}件を選択',
      '{0} of {1} selected',
      count(selected.size),
      count(items.length),
    );
    results.hidden = shown === items || !shown.length;
    const n = shown === items ? selected.size : shown.reduce((n, { id }) => n + Number(selected.has(id)), 0);
    hiddenSelections.hidden = selected.size === n;
    if (!hiddenSelections.hidden)
      hiddenSelections.textContent = uiText(
        '検索結果のほかに{0}件を選択中です。',
        '{0} items outside these results are also selected.',
        count(selected.size - n),
      );
    if (!results.hidden) {
      matches.checked = n === shown.length;
      matches.indeterminate = n > 0 && n < shown.length;
      caption.textContent = uiText(
        '検索結果の{0}件をすべて選択',
        'Select all {0} matches',
        count(shown.length),
      );
    }
  }
  function update() {
    for (const input of list.querySelectorAll('input')) input.checked = selected.has(Number(input.value));
    summary();
    changed();
  }
  function render() {
    list.replaceChildren();
    list.scrollTop = 0;
    if (!shown.length)
      list.append(el('p', 'migration-help', uiText('一致する項目はありません。', 'No matching items.')));
    for (const { id, name, size, ungrouped } of shown.slice(offset, offset + pageSize)) {
      const row = el('label', 'migration-option');
      const input = el('input');
      input.type = 'checkbox';
      input.value = String(id);
      input.checked = selected.has(id);
      input.addEventListener('change', () => {
        if (input.checked) selected.add(id);
        else selected.delete(id);
        summary();
        changed();
      });
      row.append(input, el('bdi', ungrouped ? 'ungrouped' : '', name));
      if (migrationSource(info.kind).groupBy !== 'files')
        row.append(el('span', 'migration-size', count(size)));
      list.append(row);
    }
    pager.hidden = shown.length <= pageSize;
    prev.disabled = offset === 0;
    next.disabled = offset + pageSize >= shown.length;
    page.textContent =
      count(offset + 1) +
      '–' +
      count(Math.min(offset + pageSize, shown.length)) +
      ' / ' +
      count(shown.length);
    summary();
  }
  render();
  return box;
}
