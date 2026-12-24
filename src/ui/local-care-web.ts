import { isNoteUrl } from '../lib/note-url';
import { localLabel } from '../lib/local-care-labels';
import { editBookmark } from './bookmark-editor';
import { openCardDetail } from './card-detail';
import { dialog, toast } from './dialogs';
import { button } from './elements';
import { library, memoEditors, type LibraryView } from './library-state';
import type { Favorite } from '../lib/types';
import { localCarePage, type CareOptions, type CarePage } from './local-care';
import { editNote } from './note-editor';

export function webCare(view: LibraryView): CareOptions {
  return {
    syncState: () => library.sync,
    open(page: CarePage) {
      const modal = dialog(localLabel[page]());
      const inline = (card?: Favorite) =>
        card && [...memoEditors.values()].find((form) => form.dataset.itemId === card.id);
      localCarePage(modal.body, page, {
        read: (card) => openCardDetail(card, view),
        editing: (_, card) => !!inline(card),
        edit(target, card) {
          const field = inline(card);
          if (field) {
            if (!field.isConnected) return toast(localLabel.editing());
            modal.close();
            field.scrollIntoView({ block: 'center' });
            field.querySelector('textarea')?.focus();
            return;
          }
          if (target === 'new-note') return editNote(view);
          if (card?.kind === 'bookmark' && isNoteUrl(card.url)) return editNote(view, card);
          // ブックマーク編集は画像の読み込み中に別画面が開いたら中止する。
          modal.close();
          editBookmark(view, card);
        },
      });
    },
  };
}

export function webCareButtons(view: LibraryView) {
  const care = webCare(view);
  return (['drafts', 'offline'] as const).map((page) =>
    button(localLabel[page](), 'open-' + page, () => care.open(page)),
  );
}
