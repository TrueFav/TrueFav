import { uiText } from '../lib/i18n';
import type { MarkdownTable } from '../lib/markdown';
import { parseTablePaste } from '../lib/markdown-table';
import { button, el } from './elements';

export type Cell = { row: number; column: number };
const maxCells = 1000;

// 編集中の表だけに入力欄を用意する。一覧、オフラインHTML、特に大きな表は通常表示のまま。
export function gridEditor(
  table: HTMLTableElement,
  model: MarkdownTable,
  commit: (next: MarkdownTable, focus?: Cell, editing?: HTMLInputElement) => boolean,
  tooLarge: () => void,
) {
  const { rows, align } = model;
  if (rows.length * align.length > maxCells) return;
  const wrapper = table.parentElement!;
  const inputs: HTMLInputElement[][] = [];
  const height = rows.length;
  const width = align.length;

  function focusCell({ row, column }: Cell) {
    const field = inputs[row]?.[column];
    if (!field) return;
    field.focus({ preventScroll: true });
    field.select();
    field.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function expand(h: number, w: number, focus: Cell, data: string[][] = []) {
    if (h * w > maxCells) {
      tooLarge();
      return;
    }
    const next = Array.from({ length: h }, (_, r) =>
      Array.from({ length: w }, (_, c) => data[r - focus.row]?.[c - focus.column] ?? rows[r]?.[c] ?? ''),
    );
    commit({ ...model, rows: next, align: Array.from({ length: w }, (_, i) => align[i] ?? 'left') }, focus);
  }

  function addRow(column = 0) {
    expand(height + 1, width, { row: height, column });
  }
  table.classList.add('markdown-grid');
  for (const [r, values] of rows.entries()) {
    const tr = table.rows[r];
    inputs.push([]);
    for (let c = 0; c < width; c++) {
      const td = tr.cells[c] ?? el(r === 0 ? 'th' : 'td');
      if (!td.parentElement) tr.append(td);
      const field = el('input', 'markdown-cell');
      field.autocomplete = 'off';
      field.spellcheck = false;
      field.value = values[c] ?? '';
      field.setAttribute('aria-label', uiText('{0}行目、{1}列目', 'Row {0}, column {1}', r + 1, c + 1));
      if (!r) field.placeholder = uiText('見出し {0}', 'Heading {0}', c + 1);
      // 空欄や改行を含む貼り付けを1回の変更として扱う。数式は評価しない。
      field.addEventListener('paste', (event) => {
        const text = event.clipboardData?.getData('text/plain');
        if (!text) return;
        if (text.length > 100000) {
          event.preventDefault();
          tooLarge();
          return;
        }
        if (!/[\t\r\n]/.test(text)) return;
        event.preventDefault();
        const cells = parseTablePaste(text);
        if (!cells.length) return;
        const cols = cells.reduce((n, row) => Math.max(n, row.length), 0);
        expand(Math.max(height, r + cells.length), Math.max(width, c + cols), { row: r, column: c }, cells);
      });
      field.addEventListener('input', () => {
        const previous = values[c];
        values[c] = field.value;
        if (!commit(model, undefined, field)) field.value = values[c] = previous;
      });
      let original = field.value;
      field.addEventListener('focus', () => {
        original = field.value;
      });
      field.addEventListener('keydown', (event) => {
        if (event.isComposing || event.keyCode === 229 || event.altKey || event.ctrlKey || event.metaKey)
          return;
        let row = r,
          column = c;
        const all = field.selectionStart === 0 && field.selectionEnd === field.value.length;
        switch (event.key) {
          case 'Enter':
            event.preventDefault();
            if (!event.shiftKey && r === height - 1) {
              addRow(c);
              return;
            }
            row += event.shiftKey ? -1 : 1;
            break;
          case 'Tab': {
            const i = r * width + c + (event.shiftKey ? -1 : 1);
            if (i < 0 || i >= height * width) return;
            row = Math.floor(i / width);
            column = i % width;
            break;
          }
          case 'ArrowDown':
            row++;
            break;
          case 'ArrowUp':
            row--;
            break;
          case 'ArrowRight':
            if (event.shiftKey || (!all && field.selectionStart !== field.value.length)) return;
            column++;
            break;
          case 'ArrowLeft':
            if (event.shiftKey || (!all && field.selectionEnd !== 0)) return;
            column--;
            break;
          case 'Escape':
            event.preventDefault();
            event.stopPropagation();
            if (field.value !== original) {
              field.value = original;
              field.dispatchEvent(new Event('input', { bubbles: true }));
            }
            field.blur();
            return;
          default:
            return;
        }
        if (!inputs[row]?.[column]) return;
        event.preventDefault();
        focusCell({ row, column });
      });
      inputs[r].push(field);
      td.replaceChildren(field);
    }
  }
  const actions = el('div', 'markdown-grid-actions');
  actions.append(
    button(uiText('行を追加', 'Add row'), 'markdown-action', () => addRow(), 'plus'),
    button(
      uiText('列を追加', 'Add column'),
      'markdown-action',
      () => expand(height, width + 1, { row: 0, column: width }),
      'plus',
    ),
  );
  wrapper.after(actions);
  return focusCell;
}
