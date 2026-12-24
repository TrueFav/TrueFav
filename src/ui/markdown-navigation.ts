import { uiText } from '../lib/i18n';
import { renderMarkdown } from '../lib/markdown';
import { button, el, iconButton } from './elements';
import { findInNote } from './markdown-find';
import { linkPickerLabel, noteLinkPicker, type NoteLinkSource } from './markdown-link-picker';

type Panel = 'find' | 'outline' | 'link';
type Heading = { node: HTMLHeadingElement; offset: number };

// 検索欄からフォーカスを移さず、折り返しを含む選択行の高さだけを測る。
function reveal(input: HTMLTextAreaElement, start: number, end = start) {
  input.setSelectionRange(start, end);
  if (input.scrollHeight <= input.clientHeight) return;
  const mirror = el('div', 'markdown-measure');
  const style = getComputedStyle(input);
  for (const name of [
    'font',
    'line-height',
    'letter-spacing',
    'tab-size',
    'padding',
    'white-space',
    'overflow-wrap',
    'word-break',
  ])
    mirror.style.setProperty(name, style.getPropertyValue(name));
  mirror.style.width = input.clientWidth + 'px';
  mirror.setAttribute('aria-hidden', 'true');
  const mark = el('span', '', input.value.slice(start) || '\u200b');
  mirror.append(input.value.slice(0, start), mark);
  document.body.append(mirror);
  input.scrollTop = mark.offsetTop - input.clientHeight / 3;
  mirror.remove();
}

export function markdownNavigation(
  input: HTMLTextAreaElement,
  preview: HTMLElement,
  toolbar: HTMLElement,
  links: NoteLinkSource | undefined,
  edit: (start: number, end: number, text: string) => boolean,
) {
  const tools = el('div', 'markdown-navigation');
  const panel = el('div', 'markdown-navigation-panel');
  const body = el('div');
  const close = iconButton(uiText('閉じる', 'Close'), 'close', dismiss);
  panel.append(body, close);
  panel.setAttribute('role', 'group');
  panel.hidden = true;
  let current: Panel | undefined;
  let headings: Heading[] = [];
  let position = (offset: number) => offset;
  const search = findInNote(input, (start, end) => reveal(input, start, end), edit);
  const toggles = {
    find: button(uiText('検索・置換', 'Find and replace'), 'markdown-action', () => toggle('find'), 'search'),
    outline: button(uiText('目次', 'Outline'), 'markdown-action', () => toggle('outline'), 'menu'),
    link: button(linkPickerLabel(), 'markdown-action', () => toggle('link'), 'link'),
  };
  toggles.find.setAttribute('aria-keyshortcuts', 'Control+f Meta+f');
  toggles.find.title = toggles.find.textContent + ' (Ctrl / ⌘ + F)';
  for (const [key, toggle] of Object.entries(toggles)) {
    if (key === 'link' && !links) continue;
    toggle.setAttribute('aria-expanded', 'false');
    toggle.dataset.navigation = key;
    tools.append(toggle);
  }
  toolbar.append(tools, panel);

  function dismiss() {
    if (!current) return false;
    toggles[current].setAttribute('aria-expanded', 'false');
    current = undefined;
    panel.hidden = true;
    body.replaceChildren();
    input.focus();
    return true;
  }

  function outline() {
    const list = el('div', 'markdown-navigation-list');
    // 切り替え式のプレビューを閉じている間は、目次を開いたときだけ見出しを解析する。
    if (preview.hidden) {
      headings = [];
      renderMarkdown(input.value, { onHeading: (node, offset) => headings.push({ node, offset }) });
      position = (offset) => offset;
    }
    if (!headings.length)
      list.append(
        el('p', '', uiText('見出しを追加すると目次が表示されます。', 'Add headings to see an outline.')),
      );
    for (const { node, offset } of headings) {
      const level = node.tagName.slice(1);
      const item = button(node.textContent || uiText('見出し', 'Heading'), '', () => {
        dismiss();
        reveal(input, position(offset));
        if (!preview.hidden)
          preview.scrollTop += node.getBoundingClientRect().top - preview.getBoundingClientRect().top - 8;
      });
      item.prepend(el('small', '', 'H' + level));
      item.style.paddingInlineStart = Number(level) * 10 + 'px';
      list.append(item);
    }
    body.replaceChildren(list);
  }

  function toggle(kind: Panel) {
    if (kind === current) return dismiss();
    if (current) toggles[current].setAttribute('aria-expanded', 'false');
    current = kind;
    panel.hidden = false;
    const control = toggles[kind];
    control.setAttribute('aria-expanded', 'true');
    panel.setAttribute('aria-label', control.textContent!);
    if (kind === 'outline') {
      outline();
      (body.querySelector('button') ?? close).focus();
    } else if (kind === 'find') {
      body.replaceChildren(search.group);
      search.focus();
    } else if (links) {
      const picker = noteLinkPicker(input, links, (text) => {
        const start = input.selectionStart;
        if (!edit(start, input.selectionEnd, text)) return false;
        dismiss();
        reveal(input, start + text.length);
        return true;
      });
      body.replaceChildren(picker.group);
      picker.focus();
    }
  }
  panel.addEventListener('keydown', (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.target instanceof HTMLInputElement) event.stopPropagation();
    if (event.defaultPrevented || !(event.target instanceof HTMLButtonElement)) return;
    const item = event.target;
    if (!item.closest('.markdown-navigation-list')) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const target =
        event.key === 'ArrowDown'
          ? item.nextElementSibling
          : (item.previousElementSibling ?? body.querySelector('input'));
      if (target instanceof HTMLElement) target.focus();
    }
  });
  for (const element of [input, toolbar] as HTMLElement[]) {
    element.addEventListener(
      'keydown',
      (event) => {
        if (event.isComposing || event.keyCode === 229) return;
        if (event.key === 'Escape' && current) {
          event.preventDefault();
          event.stopImmediatePropagation();
          dismiss();
        } else if (
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          !event.shiftKey &&
          event.key.toLowerCase() === 'f'
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (current === 'find') search.focus();
          else toggle('find');
        }
      },
      true,
    );
  }
  // 検索語の編集履歴はブラウザに任せる。本文や表の履歴とは混ぜない。
  panel.addEventListener('beforeinput', (event) => event.stopPropagation());
  panel.addEventListener('input', (event) => event.stopPropagation());

  function refresh() {
    if (current === 'find') search.refresh();
    if (current === 'outline') outline();
  }
  function setHeadings(next: Heading[], locate = (offset: number) => offset) {
    headings = next;
    position = locate;
    refresh();
  }
  return { setHeadings, refresh, dismiss };
}
