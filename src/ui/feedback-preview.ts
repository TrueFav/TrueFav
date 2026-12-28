import { uiText } from '../lib/i18n';
import { button, el } from './elements';

// 画面で確認した診断情報だけをコピーし、再表示後に古い結果を出さない。
export function feedbackPreview(label: string, copyLabel: string) {
  const preview = el('textarea', 'text-input');
  preview.readOnly = true;
  preview.spellcheck = false;
  preview.setAttribute('aria-label', label);
  const result = el('p', 'field-hint');
  result.setAttribute('role', 'status');
  let revision = 0;
  let text = '';
  const copy = button(copyLabel, 'button primary small', async () => {
    if (!text || preview.value !== text) return;
    const current = revision;
    try {
      await navigator.clipboard.writeText(text);
      if (current !== revision || !preview.isConnected) return;
      result.textContent = uiText('コピーしました。', 'Copied.');
    } catch {
      if (current !== revision || !preview.isConnected) return;
      preview.focus();
      preview.select();
      result.textContent = uiText('選択した内容を手動でコピーしてください。', 'Copy the selection manually.');
    }
  });
  copy.disabled = true;

  function display(value: string) {
    revision++;
    result.textContent = '';
    preview.value = text = value;
    copy.disabled = !value;
    preview.style.height = '';
    // 読み取り専用の欄は最後の行まで見えるようにする。
    if (value) preview.style.height = preview.scrollHeight + 2 + 'px';
  }
  return { preview, copy, result, display };
}
