import { showSaveDestination } from './save-destination';
import { markdownEditor } from './markdown-note';
import { loadAttachments, saveNote } from '../lib/client';
import { hasDeferredImages } from '../lib/attachment-summary';
import { attachmentEditor } from './attachments';
import { uiText } from '../lib/i18n';
import { createNote } from '../lib/note';
import type { Bookmark } from '../lib/types';
import { savedWithUndo } from './save-undo';
import { action, currentDialog, dialog } from './dialogs';
import { button, el } from './elements';
import { isDemo, library, type LibraryView } from './library-state';
import { sharingPanel } from './mcp-card-preview';
import { tagField } from './tag-editor';
import { memoRecovery } from './memo-draft';

// 独立したメモは本文が必須。ページ用のURL・投稿者・画像取得の処理は通さない。
export function editNote(view: LibraryView, current?: Bookmark) {
  const { render, refresh } = view;
  if (current && hasDeferredImages(current)) {
    const owner = currentDialog;
    void action(async () => {
      const attachments = await loadAttachments(current);
      if (currentDialog === owner) editNote(view, { ...current, attachments });
    });
    return;
  }
  const modal = dialog(
    current ? uiText('メモを編集', 'Edit note') : uiText('メモを追加', 'Add note'),
    current
      ? undefined
      : uiText(
          'URLがなくても、考えたことや調べものの続きを残せます。',
          'Save an idea or research note without a URL.',
        ),
  );
  const form = el('form', 'bookmark-form note-form');
  if (!current) showSaveDestination(modal.body);
  form.id = 'note-form';
  if (current && !isDemo) form.append(sharingPanel(current));

  const title = el('input', 'text-input');
  title.name = 'title';
  title.maxLength = 2048;
  title.value = current && current.title !== uiText('メモ', 'My note') ? current.title : '';
  const memo = el('textarea', 'text-input');
  memo.name = 'memo';
  memo.rows = 7;
  memo.required = true;
  memo.maxLength = 100000;
  memo.value = current?.memo ?? '';
  const titleLabel = el(
    'label',
    'bookmark-field',
    uiText('タイトル', 'Title') + uiText('（任意）', ' (optional)'),
  );
  const memoLabel = el('label', 'bookmark-field', uiText('メモ', 'My note'));
  titleLabel.append(title);
  memoLabel.append(memo);
  const tags = tagField(current ? { site: '', tags: current.tags } : undefined);
  const save = button(uiText('保存する', 'Save'), 'button primary', undefined, 'check');
  const format = markdownEditor(memo, save, current);
  const images = isDemo
    ? undefined
    : attachmentEditor(modal.box, current?.attachments, save, {
        allowSharing: false,
        canAdd: () => !form.inert,
      });
  const clearDraft = memoRecovery(memo, format, { post: current, title, images });
  form.append(titleLabel, memoLabel, format.root, tags.element);
  if (images) form.append(images.panel);
  modal.body.append(form);

  save.type = 'submit';
  save.setAttribute('form', form.id);
  const validate = () => {
    save.disabled = form.inert || !!images?.busy || !memo.value.trim();
  };
  images?.onImagesChange(validate);
  memo.addEventListener('input', validate);
  memo.addEventListener('keydown', (event) => {
    if (!event.isComposing && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (!save.disabled) form.requestSubmit(save);
    }
  });
  modal.footer.append(button(uiText('キャンセル', 'Cancel'), 'button secondary', modal.close), save);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (save.disabled || !memo.value.trim()) return;
    const values = tags.read();
    if (!values) return;
    const input = { title: title.value, memo: memo.value, tags: values, ...images?.changes() };
    form.inert = save.disabled = true;
    void action(async () => {
      try {
        let created: Bookmark | undefined;
        if (isDemo) {
          // デモの変更は表示中の一覧だけに留める。
          const note = await createNote(input);
          library.posts = current
            ? library.posts.map((post) =>
                post.id === current.id
                  ? {
                      ...current,
                      title: note.title,
                      memo: note.memo,
                      tags: note.tags,
                      updatedAt: note.updatedAt,
                    }
                  : post,
              )
            : [note, ...library.posts];
          library.searched = '';
          render();
        } else {
          const saved = await saveNote(input, current, format.revision());
          if (!current) created = saved;
          await clearDraft?.();
          await refresh();
        }
        modal.close();
        savedWithUndo(uiText('メモを保存しました', 'Note saved'), created, refresh);
      } finally {
        form.inert = false;
        validate();
      }
    });
  });
  validate();
  memo.focus();
}
