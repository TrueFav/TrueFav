import { showSaveDestination } from './save-destination';
import { markdownEditor } from './markdown-note';
import { saveNote } from '../lib/client';
import { uiText } from '../lib/i18n';
import { createNote } from '../lib/note';
import type { Bookmark } from '../lib/types';
import { action, dialog, toast } from './dialogs';
import { button, el } from './elements';
import { isDemo, library, type LibraryView } from './library-state';
import { sharingPanel } from './mcp-card-preview';
import { tagField } from './tag-editor';
import { memoRecovery } from './memo-draft';

// 独立したメモは本文が必須。ページ用のURL・投稿者・画像取得の処理は通さない。
export function editNote({ render, refresh }: LibraryView, current?: Bookmark) {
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
  const clearDraft = memoRecovery(memo, format.root, { id: current?.id, title });
  form.append(titleLabel, memoLabel, format.root, tags.element);
  modal.body.append(form);

  save.type = 'submit';
  save.setAttribute('form', form.id);
  const validate = () => {
    save.disabled = form.inert || !memo.value.trim();
  };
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
    const input = { title: title.value, memo: memo.value, tags: values };
    form.inert = save.disabled = true;
    void action(async () => {
      try {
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
          await saveNote(input, current);
          await clearDraft?.();
          await refresh();
        }
        modal.close();
        toast(uiText('メモを保存しました', 'Note saved'));
      } finally {
        form.inert = false;
        validate();
      }
    });
  });
  validate();
  memo.focus();
}
