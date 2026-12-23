import { uiText } from '../lib/i18n';
import { noteMatches, replaceInNote } from '../lib/markdown-navigation';
import { button, el, iconButton } from './elements';

// 検索欄にフォーカスが残る間も、現在の一致箇所が前後の文章から判別できるようにする。
export function findInNote(
  input: HTMLTextAreaElement,
  select: (start: number, end: number) => void,
  edit: (start: number, end: number, text: string) => boolean,
) {
  function field(label: string) {
    const node = el('input', 'text-input');
    node.placeholder = label;
    node.setAttribute('aria-label', label);
    node.autocomplete = 'off';
    node.spellcheck = false;
    node.maxLength = input.maxLength;
    return node;
  }
  const group = el('div', 'markdown-find');
  const query = field(uiText('メモ内を検索', 'Find in note'));
  const replacement = field(uiText('置換後の文字列', 'Replacement text'));
  const previous = iconButton(uiText('前の一致箇所', 'Previous match'), 'chevron', () => step(-1));
  const next = iconButton(uiText('次の一致箇所', 'Next match'), 'chevron', () => step(1));
  const one = button(uiText('置換', 'Replace'), 'markdown-action', () => replace(false));
  const all = button(uiText('すべて置換', 'Replace all'), 'markdown-action', () => replace(true));
  const state = el('div', 'markdown-find-state');
  state.setAttribute('role', 'status');
  let matches: number[] = [];
  let active = 0;

  function show() {
    const start = matches[active];
    const missing = start === undefined;
    next.disabled = previous.disabled = missing;
    all.disabled = one.disabled = missing || input.disabled || input.readOnly;
    state.replaceChildren();
    if (missing) {
      if (query.value) state.textContent = uiText('一致する箇所がありません', 'No matches in this note');
      return;
    }
    const end = start + query.value.length;
    const context = el('span');
    context.append(
      input.value.slice(Math.max(0, start - 16), start),
      el('mark', '', query.value),
      input.value.slice(end, end + 24),
    );
    state.append(el('b', '', active + 1 + ' / ' + matches.length), context);
  }

  function refresh(offset = input.selectionStart) {
    matches = noteMatches(input.value, query.value);
    active = Math.max(
      0,
      matches.findIndex((start) => start >= offset),
    );
    show();
  }
  function highlight() {
    const start = matches[active];
    if (start !== undefined) select(start, start + query.value.length);
  }
  function step(direction: number) {
    if (!matches.length) return;
    active = (active + direction + matches.length) % matches.length;
    show();
    highlight();
  }
  function replace(every: boolean) {
    if (one.disabled) return;
    const start = matches[active];
    const end = start + query.value.length;
    const text = every
      ? replaceInNote(input.value, query.value, replacement.value, input.maxLength)
      : replacement.value;
    if (
      text === undefined ||
      (input.value.length - (end - start) + text.length > input.maxLength && !every)
    ) {
      state.textContent = uiText('メモは10万文字までです。', 'Notes can contain up to 100,000 characters.');
      return;
    }
    if (!edit(every ? 0 : start, every ? input.value.length : end, text)) return;
    const offset = every ? 0 : start + text.length;
    refresh(offset);
    if (matches.length) highlight();
    else select(offset, offset);
  }
  for (const node of [query, replacement]) {
    node.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      if (node === query) step(event.shiftKey ? -1 : 1);
      else if (!event.repeat) replace(false);
    });
  }
  query.addEventListener('input', () => {
    refresh();
    highlight();
  });
  const searchRow = el('div');
  const replaceRow = el('div');
  searchRow.append(query, previous, next);
  replaceRow.append(replacement, one, all);
  group.append(searchRow, replaceRow, state);

  function focus() {
    const selection = input.value.slice(input.selectionStart, input.selectionEnd);
    if (selection && !selection.includes('\n')) query.value = selection;
    query.focus();
    query.select();
    refresh();
    highlight();
  }
  return { group, focus, refresh };
}
