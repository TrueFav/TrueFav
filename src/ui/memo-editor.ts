import { markdownEditor, savedMarkdown } from './markdown-note';
import { uiText } from '../lib/i18n';
import { updateMemo } from '../lib/client';
import type { Favorite } from '../lib/types';
import { normalizeMemo } from '../lib/validation';
import { cardText, releaseCardText } from './card-text';
import { action, toast } from './dialogs';
import { button, el, iconButton } from './elements';
import { isDemo, library, memoEditors, query, type LibraryView } from './library-state';
import { trackMemo } from './memo-conflict';
import { memoRecovery } from './memo-draft';

// 同じカードが一覧と関連カードの両方に表示されても、下書きは混ぜない。
const memoKey = (id: string, preview: boolean) => (preview ? 'preview-memo-' : 'memo-') + id;

export function discardMissingEdits() {
  if (memoEditors.size) {
    const ids = new Set(library.posts.map((post) => post.id));
    for (const [key, form] of memoEditors) {
      if (!ids.has(form.dataset.itemId!)) memoEditors.delete(key);
    }
  }
}

export function discardPreviewEdit(id: string) {
  memoEditors.delete(memoKey(id, true));
}

export function createMemoEditor(libraryView: LibraryView) {
  const { refresh, renderGrid } = libraryView;
  function mountMemo(card: HTMLElement, post: Favorite, preview: boolean) {
    const key = memoKey(post.id, preview);
    let view: HTMLElement | undefined = memoEditors.get(key);

    if (!view && post.memo) {
      const edit = iconButton(uiText('メモを編集', 'Edit note'), 'memo', () => {
        const latest = library.posts.find((item) => item.id === post.id);
        if (latest) editMemo(card, latest, preview);
      });
      edit.classList.add('memo-edit');
      view = cardText(
        key,
        post.memo,
        preview ? '' : (query.text ?? ''),
        { memoEdit: edit },
        savedMarkdown(post, libraryView),
      );
    }

    if (view) card.insertBefore(view, card.querySelector('.card-tags, .card-footer'));
  }

  function editMemo(card: HTMLElement, post: Favorite, preview: boolean) {
    const key = memoKey(post.id, preview);
    const existing = memoEditors.get(key);
    if (existing) {
      existing.querySelector('textarea')?.focus();
      return;
    }

    const form = el('form', 'memo-editor');
    form.dataset.itemId = post.id;
    const input = el('textarea', 'text-input');
    input.name = 'memo';
    input.rows = 3;
    input.maxLength = 100000;
    input.placeholder = uiText('覚えておきたいことを入力', 'What would you like to remember?');
    input.setAttribute('aria-label', uiText('自分のメモ', 'My note'));

    const buttons = el('div', 'memo-actions');
    const save = button(uiText('保存', 'Save'), 'button primary small');
    save.type = 'submit';
    const draft = trackMemo(input, save, post.memo);

    function close() {
      const owner = form.closest<HTMLElement>('.post-card');
      memoEditors.delete(key);
      form.remove();

      // 編集を始めた後で同期が入ることがある。閉じるときは最新のカードから表示を作り直す。
      const current = library.posts.find((item) => item.id === post.id);
      if (owner?.isConnected && current) {
        mountMemo(owner, current, preview);
        const focus =
          owner.querySelector<HTMLButtonElement>('.memo-edit') ??
          owner.querySelector<HTMLButtonElement>('.card-header .icon-button:not(.card-pin)');
        focus?.focus({ preventScroll: true });
      }
    }

    const cancel = button(uiText('キャンセル', 'Cancel'), 'button secondary small', close);
    buttons.append(cancel, save);
    const format = markdownEditor(input, save, post);
    const clearDraft = memoRecovery(input, format, { post });
    form.append(input, format.root, buttons);

    // 文字の変換中は、確定や取り消しのキーを入力側に任せる。
    input.addEventListener('keydown', (event) => {
      if (event.isComposing || input.readOnly) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        form.requestSubmit();
      }
    });

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (save.disabled) return;
      form.inert = save.disabled = cancel.disabled = input.readOnly = true;

      void action(async () => {
        try {
          const memo = normalizeMemo(draft.value);
          if ((memo ?? '') === draft.base) {
            await clearDraft?.();
            if (draft.base !== (post.memo ?? '')) await refresh();
            close();
            return;
          }

          if (isDemo) {
            library.posts = library.posts.map((item) => (item.id === post.id ? { ...item, memo } : item));
            library.searched = '';
            renderGrid();
          } else {
            await updateMemo(post.id, draft.value, draft.base, format.revision());
            await clearDraft?.();
            await refresh();
          }

          close();
          toast(
            memo ? uiText('メモを保存しました', 'Note saved') : uiText('メモを消去しました', 'Note removed'),
          );
        } catch (error) {
          form.inert = false;
          format.edit();
          draft.showConflict(error);
        } finally {
          save.disabled = draft.comparing;
          cancel.disabled = input.readOnly = false;
        }
      });
    });

    const previous = card.querySelector<HTMLElement>('.card-memo');
    if (previous) {
      releaseCardText(previous);
      previous.remove();
    }

    memoEditors.set(key, form);
    mountMemo(card, post, preview);
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }

  return mountMemo;
}
