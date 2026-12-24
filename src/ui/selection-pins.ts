import { uiText } from '../lib/i18n';
import { setSelectedPins } from '../lib/pins';
import { action, toast } from './dialogs';
import { button } from './elements';
import { library } from './library-state';

// 一部がすでに固定されている場合は、既存の順番を維持して未固定分だけを追加する。
export function selectionPinButton(
  ids: Set<string>,
  pinned: (id: string) => boolean,
  refresh: () => Promise<void>,
) {
  const add = [...ids].some((id) => !pinned(id));
  const label = add
    ? uiText('まとめてピン留め', 'Pin selection')
    : uiText('ピン留めを解除', 'Unpin selection');
  const control = button(
    label,
    'button secondary small selection-pins',
    () => {
      if (control.disabled || !control.isConnected) return;
      const cards = library.posts.filter((card) => ids.has(card.id));
      if (!cards.length || cards.length !== ids.size) return;
      control.disabled = true;
      void action(async () => {
        try {
          const count = await setSelectedPins(cards, add);
          ids.clear();
          await refresh();
          toast(
            add
              ? uiText('{0}件をピン留めしました', 'Pinned {0} cards', count)
              : uiText('{0}件のピン留めを解除しました', 'Unpinned {0} cards', count),
          );
        } finally {
          control.disabled = false;
        }
      });
    },
    'pin',
  );
  return control;
}
