import { changeMemoDraft, readMemoDraft, type DraftTarget, type MemoDraft } from '../lib/client';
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
  const target: DraftTarget = post ? `card:${post.id}` : fields.url ? 'new-link' : 'new-note';
  const initial = { memo: input.value, title: fields.title?.value };
  const status = el('div', 'memo-draft-status');
  status.setAttribute('role', 'status');
  status.title = draftHelp();
  format.root.append(status);
  let revision: string | undefined;
  let attachments: Attachments | undefined;
  let storedImages: Attachments | undefined;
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
  function sameAsOriginal() {
    if (attachments) return false;
    if (!post && !input.value.trim() && !fields.title?.value.trim()) return true;
    return input.value === initial.memo && fields.title?.value === initial.title;
  }
  async function remove() {
    if (revision) await changeMemoDraft(target, revision);
    revision = undefined;
    storedImages = undefined;
    message('clean', '');
  }

  function offer(draft: MemoDraft) {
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
          post &&
          draft.version &&
          post.updatedAt !== draft.version &&
          !confirm(
            uiText(
              '下書きの後にカードが変更されました。編集欄に下書きを読み込んで内容を確認しますか？',
              'The card changed after you started this draft. Load the draft into the editor to review before saving?',
            ),
          )
        )
          return;
        if (
          !sameAsOriginal() &&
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
      if (draft.savedAt && draft.savedAt !== post?.savedAt) return remove();
      if (
        !draft.attachments &&
        !draft.noteLinks?.length &&
        ((!post && !draft.memo.trim() && !draft.title?.trim()) ||
          (draft.memo === initial.memo && (draft.title === undefined || draft.title === initial.title)))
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
          ...(href && !post && { site: new URL(href).hostname }),
          savedAt: post?.savedAt,
          version: post?.updatedAt,
          noteLinks: format.revision()?.noteLinks,
          attachments,
        };
        await changeMemoDraft(target, revision, next, storedImages === next.attachments);
        storedImages = next.attachments;
        revision = next.revision;
        if (!dirty) message('saved', uiText('下書きをこの端末に退避しました', 'Draft saved on this device'));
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
    await queue;
    if (!offered) await remove().catch(failed);
  };
}
