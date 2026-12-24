import { changeDaily } from '../lib/daily-store';
import { dailyText } from '../lib/daily-text';
import { uiText } from '../lib/i18n';
import { openedProfile } from '../lib/profile-context';
import { undoMigration } from '../lib/repository';
import type { Bookmark } from '../lib/types';
import { toast } from './dialogs';

type PostSaveAction = { label: string; run: (created: Bookmark) => Promise<void> };

// 先に押した操作で通知を閉じる。更新後に古い保存時点のカードを取り消すことはない。
export function laterAction(refresh: () => Promise<void>, available = () => true): PostSaveAction {
  return {
    label: dailyText('later'),
    async run(card) {
      if (!available()) return;
      const profile = openedProfile();
      await changeDaily(card, { later: true });
      if (profile !== openedProfile()) return;
      await refresh();
      if (profile === openedProfile() && available()) toast(dailyText('later') + ' · ' + dailyText('saved'));
    },
  };
}

// 保存時点のカードを使う。取り込みの取り消しと同じ取引で、添付・本文・同日時の変更も照合する。
export function savedWithUndo(
  message: string,
  created: Bookmark | undefined,
  refresh: () => Promise<void>,
  edit?: (created: Bookmark) => Promise<void>,
  extra?: PostSaveAction,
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
    extra && {
      label: extra.label,
      async run() {
        if (profile === openedProfile()) await extra.run(created);
      },
    },
  );
}
