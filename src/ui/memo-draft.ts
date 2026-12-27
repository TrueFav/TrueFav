import { draftChanged, openEditorDraft, type MemoDraft } from '../lib/memo-drafts';
import { uiText } from '../lib/i18n';
import { safeUrl } from '../lib/validation';
import type { Favorite } from '../lib/types';
import type { Attachments } from '../lib/attachments';
import type { attachmentEditor } from './attachments';
import type { markdownEditor } from './markdown-note';
import { draftFailure, draftHelp } from './draft-help';
import { button, el } from './elements';
import { isDemo } from './library-state';
import './styles/memo-draft.css';

// 退避は端末内だけ。復元の操作でも本文を入力欄に戻すだけで、カードには保存しない。
export function memoRecovery(
  input: HTMLTextAreaElement,
  format: ReturnType<typeof markdownEditor>,
  fields: {
    post?: Favorite;
    title?: HTMLInputElement;
    url?: HTMLInputElement;
    images?: ReturnType<typeof attachmentEditor>;
  },
) {
  if (isDemo) return;
  const { post, images } = fields;
  const initial = { memo: input.value, title: fields.title?.value };
  const status = el('div', 'memo-draft-status');
  status.setAttribute('role', 'status');
  status.title = draftHelp();
  format.root.append(status);
  let attachments: Attachments | undefined;
  let offered: MemoDraft | undefined;
  let dirty = false;
  let finished = false;
  let restoring = false;

  function message(state: string, label: string) {
    if (status.dataset.state === state) return;
    status.dataset.state = state;
    status.textContent = label;
  }
  function failed(error: unknown) {
    message('error', draftFailure(error));
  }
  function changes() {
    const next = {
      memo: input.value,
      ...(fields.title && { title: fields.title.value }),
      noteLinks: format.revision()?.noteLinks,
      attachments,
    };
    if (!draftChanged(initial, next, !post)) return;
    const href = !post && fields.url && safeUrl(fields.url.value.trim());
    return { ...next, ...(href && { site: new URL(href).hostname }) };
  }

  function offer(draft: MemoDraft, changed: boolean) {
    offered = draft;
    if (draft.attachments && !images) {
      message(
        'offer',
        uiText(
          '画像を含む下書きは、カードの編集画面から復元してください。',
          'Open the full card editor to recover this draft with attachments.',
        ),
      );
      return;
    }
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
          changed &&
          draft.version &&
          !confirm(
            uiText(
              '下書きの後にカードが変更されました。編集欄に下書きを読み込んで内容を確認しますか？',
              'The card changed after you started this draft. Load the draft into the editor to review before saving?',
            ),
          )
        )
          return;
        if (
          changes() &&
          !confirm(
            uiText('入力中の内容を下書きに置き換えますか？', 'Replace your current edits with the draft?'),
          )
        )
          return;
        if (draft.attachments && !images?.restoreDraft(draft.attachments)) return;
        offered = undefined;
        restoring = true;
        if (fields.title && draft.title !== undefined) fields.title.value = draft.title;
        input.value = draft.memo;
        input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }));
        if (draft.noteLinks?.length) format.resumeLinks(draft.noteLinks);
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
        // 入力があれば同じ版のまま置き換え、書き込み失敗時にも元の下書きを残す。
        schedule();
      },
    );
    status.dataset.state = 'offer';
    status.replaceChildren(info, restore, discard);
  }

  // Webでは復元の確認を待つ。モバイルと同じ書き込み順・版照合を使う。
  const ready = openEditorDraft(fields.url ? 'link' : 'note', post)
    .then(async (session) => {
      const { draft, changed } = session;
      if (draft) {
        if (draftChanged(initial, draft, !post)) offer(draft, changed);
        else {
          await session.write(undefined);
          message('clean', '');
        }
      }
      return session;
    })
    .catch(failed);
  function schedule() {
    if (finished || dirty || restoring || offered) return;
    dirty = true;
    void ready
      .then(async (session) => {
        dirty = false;
        if (!session || finished || offered) return;
        const next = changes();
        if (!(await session.write(next)) || dirty || finished) return;
        if (!next) message('clean', '');
        else message('saved', uiText('下書きをこの端末に退避しました', 'Draft saved on this device'));
      })
      .catch(failed);
  }
  input.addEventListener('input', schedule);
  images?.onImagesChange(() => {
    attachments = images.changes().attachments;
    if (attachments) schedule();
  });
  fields.title?.addEventListener('input', schedule);
  // 未確認の別の下書きには触れず、この編集から作成・復元した分だけを削除する。
  return async () => {
    finished = true;
    const session = await ready;
    if (!offered) await session?.finish().catch(failed);
  };
}
