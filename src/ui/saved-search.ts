import { uiText } from '../lib/i18n';
import {
  type createShortcutStore,
  searchCriteria,
  searchNameLimit,
  type SavedSearch,
} from '../lib/library-shortcuts';
import type { Query } from '../lib/types';
import { action, dialog, toast } from './dialogs';
import { button, el, iconButton } from './elements';
import { describeSearch } from './library-options';

export const saveLabel = () => uiText('検索条件を保存', 'Save search');
export const savedLabel = () => uiText('保存した検索条件', 'Saved searches');

export function savedSearchRow(
  search: SavedSearch,
  apply: (criteria: Query) => void,
  edit: (existing: SavedSearch) => void,
) {
  const row = el('div', 'shortcut-row');
  const open = button(search.name, 'saved-search', () => {
    apply(searchCriteria(search.query));
  });
  open.title = search.name + '\n' + describeSearch(search.query).join(' · ');
  const manage = iconButton(
    uiText('「{0}」の名前を変更・削除', 'Rename or delete “{0}”', search.name),
    'edit',
    () => edit(search),
  );
  manage.classList.add('edit-search');
  manage.setAttribute('aria-haspopup', 'dialog');
  row.append(open, manage);
  return { row, open };
}

type Change = Parameters<ReturnType<typeof createShortcutStore>['change']>[0];

export function editSearch(
  query: Query,
  change: (edit: Change) => Promise<void>,
  hint: string,
  existing?: SavedSearch,
) {
  const criteria = existing?.query ?? searchCriteria(query);
  const fields = describeSearch(criteria);
  const modal = dialog(existing ? uiText('保存した検索条件を編集', 'Edit saved search') : saveLabel(), hint);
  modal.box.classList.add('saved-search-dialog');
  const form = el('form');
  form.id = 'saved-search-form';
  const label = el('label', 'field-label', uiText('検索条件の名前', 'Search name'));
  const input = el('input', 'text-input');
  input.id = label.htmlFor = 'saved-search-name';
  input.autocomplete = 'off';
  input.maxLength = searchNameLimit;
  input.value = existing?.name ?? (fields[0].length <= searchNameLimit ? fields[0] : '');
  const details = el('p', 'field-hint', fields.join(' · '));
  details.id = 'saved-search-criteria';
  input.setAttribute('aria-describedby', details.id);
  form.append(label, input, details);
  modal.body.append(form);

  const submit = button(uiText('保存する', 'Save'), 'button primary');
  submit.type = 'submit';
  submit.setAttribute('form', form.id);
  const validate = () => {
    submit.disabled = !input.value.trim();
  };
  input.oninput = validate;
  validate();
  const commit = (op: Change) => {
    if (form.inert) return;
    form.inert = modal.footer.inert = true;
    modal.setDismissible(false);
    void action(async () => {
      try {
        await change(op);
      } finally {
        form.inert = modal.footer.inert = false;
        modal.setDismissible(true);
      }
      modal.close();
      toast(
        op.type === 'delete'
          ? uiText('検索条件を削除しました', 'Search deleted')
          : uiText('検索条件を保存しました', 'Search saved'),
      );
    });
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const name = input.value;
    commit(existing ? { type: 'rename', search: existing, name } : { type: 'save', name, query: criteria });
  };
  if (existing)
    modal.footer.append(
      button(uiText('検索条件を削除', 'Delete search'), 'button danger-quiet delete-search', () => {
        if (
          window.confirm(
            uiText(
              '保存した検索条件「{0}」を削除しますか？ カードは残ります。',
              'Delete the saved search “{0}”? Your cards will stay in the library.',
              existing.name,
            ),
          )
        )
          commit({ type: 'delete', search: existing });
      }),
    );
  modal.footer.append(button(uiText('キャンセル', 'Cancel'), 'button secondary', modal.close), submit);
  input.focus();
  input.select();
}
