import { uiText } from '../lib/i18n';
import type { MemoRevision } from '../lib/memo-revisions';
import { button, el } from './elements';

function caret(input: HTMLTextAreaElement) {
  const { selectionStart, selectionEnd, selectionDirection, scrollTop } = input;
  return { selectionStart, selectionEnd, selectionDirection, scrollTop };
}
type Snapshot = ReturnType<typeof caret> & { text: string; revision?: MemoRevision };

// 本文・プレビューで共通の履歴を使う。表や表示用のDOMは保存せず、本文は最大20段階。
export function markdownHistory(
  input: HTMLTextAreaElement,
  preview: HTMLElement,
  toolbar: HTMLElement,
  restore: (text: string) => void,
) {
  const past: Snapshot[] = [];
  const future: Snapshot[] = [];
  // 履歴から本文を戻した操作を取り消すときは、参照先のIDも編集前に戻す。
  const actions = el('div', 'markdown-history');
  const history = { actions, capture, record, revision: undefined as MemoRevision | undefined };
  const undo = button(uiText('元に戻す', 'Undo edit'), 'markdown-action markdown-undo', () => move(false));
  const redo = button(uiText('やり直す', 'Redo edit'), 'markdown-action markdown-redo', () => move(true));
  undo.setAttribute('aria-keyshortcuts', 'Control+z Meta+z');
  redo.setAttribute('aria-keyshortcuts', 'Control+y Control+Shift+z Meta+Shift+z');
  actions.append(undo, redo);
  toolbar.append(actions);
  function update() {
    undo.disabled = !past.length;
    redo.disabled = !future.length;
  }
  update();

  let previous = caret(input);
  let before: ReturnType<typeof caret> | undefined;
  let group: string | HTMLInputElement | undefined;
  let lastChange = 0;
  let composing = false;
  function capture() {
    before = caret(input);
  }
  function record(text: string, action?: string | HTMLInputElement) {
    const start = before ?? previous;
    before = undefined;
    if (text === input.value) return;
    // 一続きの入力・削除、同じセルでの入力、変換中の仮入力をそれぞれ1操作にする。
    const now = performance.now();
    const typing =
      action === 'insertText' || action === 'deleteContentBackward' || action === 'deleteContentForward';
    const key = composing ? 'composition' : action instanceof HTMLInputElement || typing ? action : undefined;
    const continuous =
      key &&
      key === group &&
      (!typing ||
        (now - lastChange < 1000 &&
          start.selectionStart === previous.selectionEnd &&
          start.selectionStart === start.selectionEnd));
    if (!continuous) {
      past.push({ text, revision: history.revision, ...start });
      if (past.length > 20) past.shift();
    }
    group = key;
    // セルのEscや変換の取り消しで元の内容に戻ったら、空の操作を残さない。
    if (past.at(-1)?.text === input.value) {
      past.pop();
      group = undefined;
    }
    previous = caret(input);
    lastChange = now;
    future.length = 0;
    update();
  }

  function move(forward: boolean) {
    if (composing || input.readOnly || input.disabled) return;
    const state = (forward ? future : past).pop();
    if (!state) return;
    (forward ? past : future).push({ text: input.value, revision: history.revision, ...caret(input) });
    before = group = undefined;
    const active = document.activeElement;
    const target = active?.matches('.markdown-cell') ? '.markdown-cell' : '.markdown-task input';
    const position =
      active && preview.contains(active) ? Array.from(preview.querySelectorAll(target)).indexOf(active) : -1;
    history.revision = state.revision;
    restore(state.text);
    input.setSelectionRange(state.selectionStart, state.selectionEnd, state.selectionDirection);
    input.scrollTop = state.scrollTop;
    previous = caret(input);
    update();
    // 再描画後も同じセルやチェック項目に続けて入力できるようにする。
    const field = position >= 0 ? preview.querySelectorAll<HTMLInputElement>(target)[position] : undefined;
    (field ?? input).focus({ preventScroll: true });
    if (field?.classList.contains('markdown-cell')) field.select();
  }

  function shortcut(event: KeyboardEvent) {
    if (
      composing ||
      event.isComposing ||
      event.keyCode === 229 ||
      event.altKey ||
      !(event.ctrlKey || event.metaKey)
    )
      return;
    const key = event.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    event.preventDefault();
    event.stopPropagation();
    move(key === 'y' || event.shiftKey);
  }

  for (const node of [input, preview, toolbar] as HTMLElement[]) {
    node.addEventListener('keydown', shortcut);
    node.addEventListener('beforeinput', (event) => {
      if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
        if (!event.cancelable || event.isComposing) return;
        event.preventDefault();
        move(event.inputType === 'historyRedo');
      } else if (node === input) capture();
    });
    node.addEventListener('compositionstart', () => {
      group = undefined;
      composing = true;
    });
    node.addEventListener('compositionend', () => {
      composing = false;
      group = undefined;
    });
    node.addEventListener('focusout', () => {
      group = undefined;
    });
  }
  return history;
}
