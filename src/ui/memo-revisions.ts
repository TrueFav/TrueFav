import { currentLanguage, uiText } from '../lib/i18n';
import {
  canRestoreRevision,
  clearMemoRevisions,
  memoRevisions,
  type MemoRevision,
} from '../lib/memo-revisions';
import type { Favorite } from '../lib/types';
import { noteDialog } from './markdown-dialog';
import { button, el } from './elements';
import { action } from './dialogs';
import type { createMarkdownEditor } from './markdown-editor';

// 保存済みのメモを編集する画面だけで履歴の読み取りと比較ダイアログを有効にする。
export function attachRevisions(
  input: HTMLTextAreaElement,
  editor: ReturnType<typeof createMarkdownEditor>,
  post: Favorite,
) {
  const versions = revisionsButton(input, post, (revision) => {
    editor.edit(0, input.value.length, revision.memo, revision);
  });
  editor.historyActions.append(versions);
}

// 最初と最後の変更を含む範囲を強調する。長い本文でも比較量は文字数に比例する。
function comparedText(label: string, text: string, other: string) {
  const section = el('section');
  const raw = el('pre');
  raw.tabIndex = 0;
  section.append(el('h3', '', label), raw);
  let start = 0;
  const length = Math.min(text.length, other.length);
  while (start < length && text[start] === other[start]) start++;
  let end = 0;
  while (start + end < length && text.at(-1 - end) === other.at(-1 - end)) end++;
  if (/[\uDC00-\uDFFF]/.test(text.charAt(start))) start--;
  if (/[\uDC00-\uDFFF]/.test(text.charAt(text.length - end))) end--;
  const stop = text.length - end;
  raw.append(text.slice(0, start), el('mark', '', text.slice(start, stop)), text.slice(stop));
  if (!text) raw.textContent = uiText('（メモはありません）', '(No note)');
  return section;
}

function revisionsButton(input: HTMLTextAreaElement, post: Favorite, apply: (version: MemoRevision) => void) {
  const title = uiText('変更履歴', 'Note history');
  const open = button(title, 'markdown-action memo-revisions', () => void action(review));
  open.setAttribute('aria-haspopup', 'dialog');
  return open;

  async function review() {
    if (open.disabled) return;
    open.disabled = true;
    const versions = await memoRevisions(post).finally(() => (open.disabled = false));
    const owner = input.closest('dialog');
    if (!input.isConnected || input.disabled || input.readOnly || (owner && !owner.open)) return;
    const modal = noteDialog(title);
    // 画面ロックなどで編集画面が閉じられたら、前面の比較画面も残さない。
    owner?.addEventListener('close', modal.close, { once: true });
    modal.box.addEventListener('close', () => owner?.removeEventListener('close', modal.close), {
      once: true,
    });
    modal.box.classList.add('memo-revisions-dialog');
    const close = button(uiText('閉じる', 'Close'), 'button secondary small', modal.close);
    const info = el(
      'p',
      'memo-revisions-info',
      uiText(
        'この端末のこの一覧だけに、本文の変更前の内容を最大20版、合計20万文字まで残します。履歴は同期や書き出しの対象外です。',
        'This library keeps up to 20 past versions of this note on this device, up to 200,000 characters in total. History is not synced or exported.',
      ),
    );
    modal.body.append(info);
    modal.footer.append(close);
    if (!versions.length) {
      modal.body.append(el('p', '', uiText('まだ変更履歴がありません。', 'No revisions yet.')));
      return;
    }

    const draft = input.value;
    const picker = el('select', 'text-input memo-revisions-picker');
    picker.setAttribute('aria-label', uiText('保存した版を選択', 'Choose a saved version'));
    for (const [index, version] of versions.entries()) {
      const date = new Date(version.updatedAt).toLocaleString(currentLanguage());
      picker.append(new Option(`${date} · ${version.memo.slice(0, 45).replace(/\s+/g, ' ')}`, String(index)));
    }
    const comparison = el('div', 'memo-revisions-compare');
    const help = el(
      'p',
      'memo-revisions-info',
      uiText(
        '選んだ版を編集欄に戻し、内容を確認してから保存します。タイトルとタグは変わりません。',
        'Load a version into the editor and review it before saving. Your title and tags stay unchanged.',
      ),
    );
    const selected = () => versions[picker.selectedIndex];
    const load = button(
      uiText('編集欄に戻す', 'Load into editor'),
      'button primary small memo-revisions-restore',
      () =>
        void action(async () => {
          const version = selected();
          picker.disabled = load.disabled = clear.disabled = true;
          const available = await canRestoreRevision(post, version);
          if (!modal.box.open) return;
          if (!available || !input.isConnected || input.readOnly || input.disabled || input.value !== draft) {
            help.textContent = uiText(
              '確認中に記録が変更されました。開き直してください。',
              'The item changed during review. Reopen it to try again.',
            );
            return;
          }
          modal.close();
          apply(version);
          input.focus();
        }),
    );
    function compare() {
      const text = selected().memo.replace(/\r\n?/g, '\n');
      load.disabled = draft === text;
      comparison.replaceChildren(
        comparedText(uiText('選択した版', 'Selected version'), text, draft),
        comparedText(uiText('現在の編集内容', 'Current draft'), draft, text),
      );
    }
    picker.addEventListener('change', compare);
    compare();
    const clear = button(
      uiText('このメモの履歴を消去', 'Clear this note’s history'),
      'button secondary small memo-revisions-clear',
      () => {
        if (
          !confirm(
            uiText(
              'この端末のこのメモの変更履歴をすべて消去します。元に戻せません。現在のメモは残ります。',
              'Permanently clear this note’s entire history on this device? The current note will stay.',
            ),
          )
        )
          return;
        clear.disabled = load.disabled = true;
        picker.disabled = true;
        void action(async () => {
          if (await clearMemoRevisions(post, versions)) modal.close();
          else
            help.textContent = uiText(
              '確認中に記録が変更されました。開き直してください。',
              'The item changed during review. Reopen it to try again.',
            );
        });
      },
    );
    modal.body.append(picker, comparison, help, clear);
    modal.footer.append(load);
    picker.focus();
  }
}
