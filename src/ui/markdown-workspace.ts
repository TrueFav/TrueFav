import { uiText } from '../lib/i18n';
import { button, el, icon } from './elements';

// 元のフォームは閉じず、本文とプレビューをそのまま移す。表の編集履歴や入力途中の値を共有する。
export function expandMarkdown(
  input: HTMLTextAreaElement,
  controls: HTMLElement,
  toolbar: HTMLElement,
  save: HTMLButtonElement,
  dismissNavigation: () => boolean,
) {
  const box = el('dialog', 'markdown-workspace');
  const title = uiText('メモを編集', 'Edit note');
  box.setAttribute('aria-label', title);
  const header = el('div', 'markdown-workspace-header');
  const heading = el('h2');
  heading.append(icon('memo'), title);
  const back = button(
    uiText('元の画面へ', 'Back to form'),
    'button secondary small markdown-shrink',
    restore,
  );
  const submit = button(uiText('保存する', 'Save'), 'button primary small markdown-save', commit, 'check');
  header.append(heading, back, submit);

  const body = el('div', 'markdown-workspace-body');
  const source = el('label', 'markdown-source');
  const count = el('span', 'markdown-count');
  const caption = el('span', 'markdown-source-caption', 'Markdown');
  caption.append(count);
  const inputPlace = document.createComment('memo');
  const controlsPlace = document.createComment('preview');
  function moveEditor(move: () => void) {
    const { selectionStart, selectionEnd, selectionDirection, scrollTop } = input;
    move();
    input.focus({ preventScroll: true });
    input.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
    input.scrollTop = scrollTop;
  }
  function update() {
    count.textContent = input.value.length.toLocaleString() + ' / ' + input.maxLength.toLocaleString();
    submit.disabled = save.disabled;
  }
  // 添付画像などの処理で、元のフォームの保存可否が入力とは別に変わることがある。
  const observer = new MutationObserver(update);
  observer.observe(save, { attributes: true, attributeFilter: ['disabled'] });
  // 一覧のインライン編集は通常 Esc で取り消す。拡大中の最初の Esc は縮小だけに使う。
  function restore() {
    if (!box.isConnected) return;
    observer.disconnect();
    box.removeEventListener('input', update);
    moveEditor(() => {
      box.close();
      inputPlace.replaceWith(input);
      controls.prepend(toolbar);
      controlsPlace.replaceWith(controls);
      box.remove();
    });
  }
  function commit() {
    if (save.disabled) return;
    restore();
    // 元の保存ボタンに戻し、必須欄の検査や競合の確認も通常の編集と同じ手順で行う。
    save.click();
  }
  box.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (!dismissNavigation()) restore();
  });
  box.addEventListener(
    'keydown',
    (event) => {
      if (event.isComposing || event.keyCode === 229) return;
      // セル内の Esc はそのセルの変更だけを戻す。
      if (event.key === 'Escape' && !(event.target as HTMLElement).matches('.markdown-cell')) {
        event.preventDefault();
        event.stopPropagation();
        if (!dismissNavigation()) restore();
      } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        if ((event.target as HTMLElement).closest('.markdown-navigation-panel')) return;
        event.preventDefault();
        event.stopPropagation();
        commit();
      }
    },
    true,
  );
  box.addEventListener('input', update);
  moveEditor(() => {
    input.replaceWith(inputPlace);
    controls.replaceWith(controlsPlace);
    source.append(caption, input);
    body.append(source, controls);
    box.append(header, toolbar, body);
    document.body.append(box);
    update();
    box.showModal();
  });
}
