import { uiText } from '../lib/i18n';
import {
  continueMarkdownList,
  formatMarkdown,
  type MarkdownEdit,
  type MarkdownFormat,
} from '../lib/markdown-edit';
import { button, el, icon } from './elements';

type Tool = MarkdownFormat | 'table';
function toolLabels(): Record<Tool, string> {
  return {
    heading: uiText('見出し', 'Heading'),
    bold: uiText('太字', 'Bold'),
    italic: uiText('斜体', 'Italic'),
    link: uiText('リンクを挿入', 'Insert link'),
    bullet: uiText('箇条書き', 'Bulleted list'),
    number: uiText('番号付きリスト', 'Numbered list'),
    check: uiText('チェックリスト', 'Checklist'),
    table: uiText('表を追加', 'Add table'),
    code: uiText('コード', 'Code formatting'),
  };
}

const shortcuts: Partial<Record<Tool, string>> = { bold: 'B', italic: 'I', link: 'K' };
const paths: Partial<Record<Tool, string>> = {
  bullet: 'M4 6h.75M4 12h.75M4 18h.75M9 6h12M9 12h12M9 18h12',
  number: 'M3 5l2-1v5M3.5 9h3M3 15a1.8 1.8 0 1 1 3 1.3L3 20h4M10 7h11M10 17h11',
  check: 'M2.5 6l2 2L8 4M2.5 16l2 2L8 14M11 6h10M11 16h10',
  table: 'M3 4h18v16H3zM3 9h18M3 14.5h18M12 9v11',
  code: 'M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16',
};

function symbol(name: Tool) {
  if (name === 'link') return icon('link');
  const d = paths[name];
  if (!d) return el('span', '', name === 'heading' ? 'H' : name === 'bold' ? 'B' : 'I');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

export function markdownTools(
  input: HTMLTextAreaElement,
  addTable: () => void,
  feedback: (message: string) => void,
): HTMLElement {
  const labels = toolLabels();
  const tools = el('div', 'markdown-tools');
  tools.setAttribute('role', 'group');
  tools.setAttribute('aria-label', uiText('メモの書式', 'Note formatting'));
  let composing = false;
  let skipBreak = false;
  const locked = () => input.readOnly || input.disabled || composing;
  function apply(edit: MarkdownEdit) {
    const { start, end, text, from, to } = edit;
    if (input.value.length - (end - start) + text.length > input.maxLength && input.maxLength >= 0) {
      feedback(uiText('メモは10万文字までです。', 'Notes can contain up to 100,000 characters.'));
      return;
    }
    const options = { bubbles: true, inputType: 'insertReplacementText' };
    input.focus({ preventScroll: true });
    if (!input.dispatchEvent(new InputEvent('beforeinput', { ...options, cancelable: true }))) return;
    input.setRangeText(text, start, end, 'end');
    input.setSelectionRange(from, to);
    input.dispatchEvent(new InputEvent('input', options));
  }
  function format(name: Tool) {
    if (locked()) return;
    if (name === 'table') return addTable();
    const edit = formatMarkdown(
      name,
      input.value,
      input.selectionStart,
      input.selectionEnd,
      uiText('リンク名', 'Link text'),
    );
    if (edit) apply(edit);
    else
      feedback(
        uiText(
          'リンク名は角括弧を含まない1行を選んでください。',
          'Select one line without square brackets for the link text.',
        ),
      );
  }

  for (const name of Object.keys(labels) as Tool[]) {
    const label = labels[name];
    const key = shortcuts[name];
    const btn = button('', '', () => format(name));
    btn.replaceChildren(symbol(name));
    btn.dataset.format = name;
    btn.setAttribute('aria-label', label);
    btn.title = key ? label + ' (Ctrl / ⌘ + ' + key + ')' : label;
    if (key) btn.setAttribute('aria-keyshortcuts', 'Control+' + key + ' Meta+' + key);
    // 選択範囲と編集中のフォーカスを保つ。キーボードからも通常のボタンとして使える。
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    tools.append(btn);
  }

  input.addEventListener('compositionstart', () => {
    composing = true;
  });
  input.addEventListener('compositionend', () => {
    composing = false;
  });
  input.addEventListener('keydown', (e) => {
    skipBreak =
      e.key === 'Enter' &&
      (e.shiftKey || e.altKey || e.metaKey || e.ctrlKey || e.isComposing || e.keyCode === 229);
    if (
      locked() ||
      e.defaultPrevented ||
      e.isComposing ||
      e.keyCode === 229 ||
      e.altKey ||
      e.shiftKey ||
      !(e.ctrlKey || e.metaKey)
    )
      return;
    const name = (Object.keys(shortcuts) as Tool[]).find((key) => shortcuts[key] === e.key.toUpperCase());
    if (!name) return;
    e.preventDefault();
    if (!e.repeat) format(name);
  });
  input.addEventListener('keyup', () => {
    skipBreak = false;
  });
  input.addEventListener('blur', () => {
    composing = skipBreak = false;
  });

  // スマホの仮想キーボードではEnterのkeydownが来ないこともある。改行の直前だけを扱う。
  input.addEventListener('beforeinput', (e) => {
    if (e.inputType !== 'insertLineBreak' && e.inputType !== 'insertParagraph') return;
    if (
      skipBreak ||
      locked() ||
      !e.cancelable ||
      e.defaultPrevented ||
      e.isComposing ||
      input.selectionStart !== input.selectionEnd
    )
      return;
    const edit = continueMarkdownList(input.value, input.selectionStart);
    if (!edit) return;
    e.preventDefault();
    apply(edit);
  });
  return tools;
}
