import { currentProfile } from './profile-session';
import { showProfiles } from './profile-panel';
import { profileTransferButton } from './profile-transfer';
import { uiText } from '../lib/i18n';
import { selectionPinButton } from './selection-pins';
import { selectionLinksButton } from './selection-links';
import { button, el, iconButton } from './elements';
import { isDemo, selected, type LibraryView } from './library-state';
import { editTags } from './tag-editor';

export function createLibrarySelection(
  view: LibraryView,
  grid: HTMLElement,
  pinned: (id: string) => boolean,
  deleteSelected: (ids: string[]) => void,
  addButtons: (bar: HTMLElement) => void,
) {
  const batchBar = el('div', 'batch-bar');
  batchBar.hidden = true;
  const selectAll = button(
    uiText('表示中を選択', 'Select visible'),
    'select-all',
    () => {
      // 画面にあるチェック欄だけを更新する。選択操作では検索もカードの作り直しも不要。
      const checks = grid.querySelectorAll<HTMLInputElement>('.card-checkbox input');
      const clear = [...checks].every((check) => check.checked);
      for (const check of checks) {
        if (clear) selected.delete(check.value);
        else selected.add(check.value);
      }
      reflectSelection();
    },
    'check',
  );

  function reflectSelection() {
    for (const check of grid.querySelectorAll<HTMLInputElement>('.card-checkbox input')) {
      check.checked = selected.has(check.value);
      check.closest('.post-card')?.classList.toggle('selected', check.checked);
    }
    renderSelection();
  }

  function renderSelection() {
    batchBar.replaceChildren();
    batchBar.hidden = selected.size === 0;
    if (selected.size) {
      batchBar.append(
        iconButton(uiText('選択を解除', 'Clear selection'), 'close', () => {
          selected.clear();
          reflectSelection();
        }),
        el('strong', '', uiText('{0}件を選択中', '{0} selected', selected.size)),
        button(
          uiText('タグを編集', 'Edit tags'),
          'button primary small',
          () => editTags(view, [...selected], true),
          'tag',
        ),
      );
      batchBar.append(selectionLinksButton());
      if (!isDemo) batchBar.append(selectionPinButton(selected, pinned, view.refresh));
      if (!isDemo)
        batchBar.append(profileTransferButton(view, showProfiles, { current: () => currentProfile }));
      batchBar.append(
        button(
          uiText('削除', 'Move to trash'),
          'button danger-quiet small',
          () => void deleteSelected([...selected]),
          'trash',
        ),
      );
    }
    if (selected.size) addButtons(batchBar);
  }

  return { selectAll, batchBar, renderSelection };
}
