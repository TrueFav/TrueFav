import { uiText } from '../lib/i18n';
import { openedProfile } from '../lib/profile-context';
import { undoMigration } from '../lib/repository';
import type { Bookmark } from '../lib/types';
import { toast } from './dialogs';

// 保存時点のカードを使う。取り込みの取り消しと同じ取引で、添付・本文・同日時の変更も照合する。
export function savedWithUndo(
  message: string,
  created: Bookmark | undefined,
  refresh: () => Promise<void>,
  edit?: (created: Bookmark) => Promise<void>,
) {
  if (!created) return toast(message);
  const profile = openedProfile();
  toast(
    message,
    false,
    {
      label: uiText('保存を取り消す', 'Undo save'),
      async run() {
        if (profile !== openedProfile()) return;
        const moved = await undoMigration([created]);
        if (profile !== openedProfile()) return;
        if (moved) await refresh();
        if (profile !== openedProfile()) return;
        toast(
          moved
            ? uiText(
                'ゴミ箱に移しました。ゴミ箱から元に戻せます。',
                'Moved to Trash. You can restore this card there.',
              )
            : uiText(
                '変更済みか、すでにないカードです。移動しませんでした。',
                'This card changed or is no longer available. Nothing was moved.',
              ),
        );
      },
    },
    edit && {
      label: uiText('編集', 'Edit'),
      async run() {
        if (profile === openedProfile()) await edit(created);
      },
    },
  );
}
