import { MemoConflictError } from '../lib/client';
import { uiText } from '../lib/i18n';
import { button, el } from './elements';

// 一覧と編集ダイアログで共通。編集中に一覧が更新されても、比較元は勝手に入れ替えない。
export function trackMemo(input: HTMLTextAreaElement, save: HTMLButtonElement, original = '') {
  let base = original;
  let comparing = false;
  input.value = original;

  function showConflict(error: unknown) {
    if (!(error instanceof MemoConflictError)) throw error;
    comparing = true;

    // 保存処理が同じトランザクションで読み直した内容を、下書きの隣に表示する。
    const latest = error.currentMemo;
    const panel = el('div', 'memo-conflict');
    const message = el('p', '', error.message);
    message.setAttribute('role', 'alert');
    const text = el('p', 'memo-latest', latest || uiText('（メモはありません）', '(No note)'));
    text.tabIndex = 0;

    // 選択だけでは保存しない。次の保存ではここで確認したメモと照合する。
    function choose(useLatest: boolean) {
      if (useLatest) {
        input.value = latest;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      base = latest;
      comparing = save.disabled = false;
      panel.remove();
      input.focus();
    }

    const controls = el('div', 'memo-actions');
    controls.append(
      button(uiText('最新のメモを使う', 'Use latest note'), 'button secondary small memo-use-latest', () =>
        choose(true),
      ),
      button(
        uiText('下書きで編集を続ける', 'Keep editing draft'),
        'button secondary small memo-keep-draft',
        () => choose(false),
      ),
    );
    panel.append(message, text, controls);
    (input.closest('label') ?? input).after(panel);
    text.focus();
  }

  return {
    get base() {
      return base;
    },
    get value() {
      // textarea は改行を LF にそろえる。未編集なら取り込んだメモの元の改行を保つ。
      return input.value === base.replace(/\r\n?/g, '\n') ? base : input.value;
    },
    get comparing() {
      return comparing;
    },
    showConflict,
  };
}
