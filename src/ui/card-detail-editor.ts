import { detailLabel } from '../lib/card-detail-labels';
import { cardHeading } from '../lib/card-heading';
import { saveNote, updateCardDetails } from '../lib/client';
import { domainTag } from '../lib/domain-tags';
import { uiText } from '../lib/i18n';
import type { Favorite } from '../lib/types';
import { UserError } from '../lib/user-error';
import { normalizeNoteFields, normalizeMemo } from '../lib/validation';
import { button, el } from './elements';
import { isDemo, library } from './library-state';
import { markdownEditor, releaseMarkdown } from './markdown-note';
import { memoRecovery } from './memo-draft';
import { tagField } from './tag-editor';

// 同じカードを行き来してもフォームは一つ。DOMを保つことで表の編集中の値、
// Undo、選択範囲を維持し、保存するときだけリポジトリの版照合を通す。
export function detailEditor(
  post: Favorite,
  open: (next: Favorite) => void,
  commit: () => void,
  cancel: () => void,
) {
  const { note, title: displayTitle } = cardHeading(post);
  const form = el('form', 'bookmark-form detail-form');
  const title = note ? el('input', 'text-input') : undefined;
  if (title && note) {
    title.name = 'title';
    title.maxLength = 2048;
    title.value = note.title;
    const field = el(
      'label',
      'bookmark-field',
      uiText('タイトル', 'Title') + uiText('（任意）', ' (optional)'),
    );
    field.append(title);
    form.append(field);
  }
  if (!note) form.append(el('h2', 'detail-title', displayTitle));
  const initialTitle = title?.value;
  const input = el('textarea', 'text-input');
  input.name = 'memo';
  input.maxLength = 100000;
  input.required = !!note;
  input.rows = 9;
  input.value = post.memo ?? '';
  const field = el('label', 'bookmark-field', uiText('自分のメモ', 'My note'));
  field.append(input);
  const save = button(uiText('保存する', 'Save'), 'button primary detail-save', commit, 'check');
  const actions = el('div', 'detail-edit-actions');
  actions.append(button(uiText('キャンセル', 'Cancel'), 'button secondary', cancel), save);
  const format = markdownEditor(input, save, post, open);
  const clearDraft = memoRecovery(input, format, { post, title });
  const tags = tagField({ site: note ? '' : domainTag(post.url), tags: post.tags, idPrefix: 'detail-' });
  form.append(field, format.root, tags.element);
  form.onsubmit = (event) => {
    event.preventDefault();
    save.click();
  };
  input.addEventListener('keydown', (event) => {
    if (!event.isComposing && (event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      save.click();
    }
  });
  function validate() {
    save.disabled = !!note && !input.value.trim();
  }
  input.addEventListener('input', validate);
  validate();

  function dirty() {
    if (title?.value !== initialTitle || input.value !== (post.memo ?? '')) return true;
    try {
      return JSON.stringify(tags.pending()) !== JSON.stringify(post.tags);
    } catch {
      return true;
    }
  }

  async function submit(latest: Favorite) {
    if (latest.savedAt !== post.savedAt || latest.id !== post.id || latest.updatedAt !== post.updatedAt)
      throw new UserError(
        uiText(
          '確認中に記録が変更されました。開き直してください。',
          'The item changed during review. Reopen it to try again.',
        ),
      );
    const values = tags.read();
    if (!values || save.disabled) return false;
    const data = { memo: input.value, tags: values };
    if (isDemo) {
      const fields = note
        ? normalizeNoteFields({ ...data, title: title?.value })
        : { memo: normalizeMemo(input.value) };
      library.posts = library.posts.map((item) =>
        item === latest ? { ...latest, ...fields, tags: values, updatedAt: new Date().toISOString() } : item,
      );
      library.searched = '';
    } else if (note) {
      await saveNote({ ...data, title: title?.value }, note, format.revision());
    } else {
      await updateCardDetails(post, data, format.revision());
    }
    await dispose();
    return true;
  }
  async function dispose() {
    releaseMarkdown(form);
    await clearDraft?.();
  }
  return {
    form,
    actions,
    input,
    dirty,
    submit,
    dispose,
    dismiss: format.dismiss,
    repaint: format.repaint,
    label: note ? uiText('メモを編集', 'Edit note') : detailLabel.annotate(),
  };
}
