import { changeMemoDraft, readMemoDraft, type DraftTarget, type MemoDraft } from '../lib/client';
import { uiText } from '../lib/i18n';
import { safeUrl } from '../lib/validation';
import { button, el } from './elements';
import { isDemo } from './library-state';
import './styles/memo-draft.css';

// 退避は端末内だけ。復元の操作でも本文を入力欄に戻すだけで、カードには保存しない。
export function memoRecovery(
  input: HTMLTextAreaElement,
  controls: HTMLElement,
  fields: { id?: string; title?: HTMLInputElement; url?: HTMLInputElement },
) {
  if (isDemo) return;
  const target: DraftTarget = fields.id ? `card:${fields.id}` : fields.title ? 'new-note' : 'new-link';
  const initial = { memo: input.value, title: fields.title?.value };
  const status = el('div', 'memo-draft-status');
  status.setAttribute('role', 'status');
  controls.append(status);
  let revision: string | undefined;
  let offered: MemoDraft | undefined;
  let dirty = false;
  let finished = false;
  let restoring = false;

  function message(state: string, label: string) {
    if (status.dataset.state === state) return;
    status.dataset.state = state;
    status.textContent = label;
  }
  function failed() {
    message(
      'error',
      uiText(
        '下書きを退避できません。閉じる前にメモを保存してください。',
        'Draft unavailable. Save the note before closing.',
      ),
    );
  }
  function sameAsOriginal() {
    if (!fields.id && !input.value.trim() && !fields.title?.value.trim()) return true;
    return input.value === initial.memo && fields.title?.value === initial.title;
  }
  async function remove() {
    if (revision) await changeMemoDraft(target, revision);
    revision = undefined;
    message('clean', '');
  }

  function offer(draft: MemoDraft) {
    offered = draft;
    const info = el(
      'span',
      '',
      uiText(
        '前の下書きがあります。復元か破棄を選ぶまで、自動退避は一時停止します。',
        'An earlier draft is available. Autosave is paused until you restore or discard it.',
      ),
    );
    if (draft.site) info.append(' (' + draft.site + ')');
    const restore = button(
      uiText('下書きを復元', 'Restore draft'),
      'markdown-action memo-draft-restore',
      () => {
        if (
          !sameAsOriginal() &&
          !confirm(
            uiText('入力中の内容を下書きに置き換えますか？', 'Replace your current edits with the draft?'),
          )
        )
          return;
        offered = undefined;
        restoring = true;
        if (fields.title && draft.title !== undefined) fields.title.value = draft.title;
        input.value = draft.memo;
        input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }));
        restoring = false;
        input.focus();
        message(
          'saved',
          uiText(
            '下書きを復元しました。保存するまでカードには反映されません。',
            'Draft restored. Save to apply your changes.',
          ),
        );
      },
    );
    const discard = button(
      uiText('下書きを破棄', 'Discard draft'),
      'markdown-action memo-draft-discard',
      () => {
        offered = undefined;
        queue = queue.then(remove).catch(failed);
        if (!sameAsOriginal()) schedule();
      },
    );
    status.dataset.state = 'offer';
    status.replaceChildren(info, restore, discard);
  }

  // 最初の読み込み中や、前の書き込み中に届いた入力は、最新の内容にまとめる。
  let queue = readMemoDraft(target)
    .then(async (draft) => {
      if (!draft) return;
      revision = draft.revision;
      if (
        (!fields.id && !draft.memo.trim() && !draft.title?.trim()) ||
        (draft.memo === initial.memo && (draft.title === undefined || draft.title === initial.title))
      )
        await remove();
      else offer(draft);
    })
    .catch(failed);
  function schedule() {
    if (finished || dirty || restoring || offered) return;
    dirty = true;
    queue = queue
      .then(async () => {
        dirty = false;
        if (finished || offered) return;
        if (sameAsOriginal()) return remove();
        const href = fields.url && safeUrl(fields.url.value.trim());
        const next: MemoDraft = {
          revision: crypto.randomUUID(),
          memo: input.value,
          ...(fields.title && { title: fields.title.value }),
          ...(href && !fields.id && { site: new URL(href).hostname }),
        };
        await changeMemoDraft(target, revision, next);
        revision = next.revision;
        if (!dirty) message('saved', uiText('下書きをこの端末に退避しました', 'Draft saved on this device'));
      })
      .catch(failed);
  }
  input.addEventListener('input', schedule);
  fields.title?.addEventListener('input', schedule);
  // 未確認の別の下書きには触れず、この編集から作成・復元した分だけを削除する。
  return async () => {
    finished = true;
    await queue;
    if (!offered) await remove().catch(failed);
  };
}
