import { cardHeading } from '../lib/card-heading';
import { isRegisteredProvider } from '../integrations/cloud';
import { currentLanguage, uiText } from '../lib/i18n';
import { choosePendingMemo, pendingMemoConflicts, type PendingMemoConflict } from '../lib/sync';
import { button, el } from './elements';
import { isDemo, library } from './library-state';

// 同じカードでも、比較中にどちらかが更新されたら選び直してもらう。
function sameNotes(a: PendingMemoConflict, b: PendingMemoConflict) {
  return (
    a.id === b.id &&
    a.remoteYoutubeChannel === b.remoteYoutubeChannel &&
    a.remotePageImage === b.remotePageImage &&
    a.localMemo === b.localMemo &&
    a.remoteMemo === b.remoteMemo &&
    a.localUpdatedAt === b.localUpdatedAt &&
    a.remoteUpdatedAt === b.remoteUpdatedAt
  );
}

export function pendingMemoPanel() {
  const element = el('section', 'pending-memos');
  const toggle = button('', 'button secondary pending-memos-toggle', () => {
    expanded = !expanded;
    update();
  });
  const list = el('div');
  list.id = 'pending-memo-list';
  toggle.setAttribute('aria-controls', list.id);
  element.append(toggle, list);

  let expanded = false;
  let saving = false;
  let group = 0;
  const rows = new Map<string, ReturnType<typeof comparison>>();

  function canConfirm() {
    return !saving && library.sync.status === 'connected' && isRegisteredProvider(library.sync.provider);
  }

  function comparison(conflict: PendingMemoConflict) {
    const field = el('fieldset', 'pending-memo');
    const card = library.posts.find((post) => post.id === conflict.id);
    const title = card?.kind === 'bookmark' ? cardHeading(card).title : card?.text.slice(0, 80);
    field.append(el('legend', '', title || card?.url || conflict.id));

    const options = el('div', 'pending-memo-options');
    const name = 'pending-memo-' + ++group;
    function option(side: 'local' | 'remote', label: string, memo: string, updatedAt: string) {
      const column = el('div');
      const radio = el('input', 'pending-memo-' + side);
      radio.type = 'radio';
      radio.name = name;
      const heading = el('label');
      heading.append(radio, el('strong', '', label));
      const text = el('p', 'pending-memo-text', memo || uiText('（メモはありません）', '(No note)'));
      text.tabIndex = 0;
      column.append(heading, el('small', '', new Date(updatedAt).toLocaleString(currentLanguage())), text);
      options.append(column);
      return radio;
    }
    const local = option(
      'local',
      uiText('この端末', 'This device'),
      conflict.localMemo,
      conflict.localUpdatedAt,
    );
    const remote = option(
      'remote',
      uiText('クラウド', 'Cloud'),
      conflict.remoteMemo,
      conflict.remoteUpdatedAt,
    );
    const result = el('p', 'field-hint');
    result.setAttribute('role', 'status');
    const actions = el('div', 'pending-memo-actions');
    const confirm = button(
      uiText('選択を確定', 'Confirm selection'),
      'button primary small pending-memo-confirm',
      () => void save(),
    );
    const clear = button(uiText('選択を解除', 'Clear selection'), 'button text-button small', () => {
      local.checked = remote.checked = false;
      refresh();
    });
    actions.append(confirm, clear);
    field.append(options, actions, result);
    options.addEventListener('change', refresh);

    function refresh() {
      clear.disabled = !local.checked && !remote.checked;
      confirm.disabled = clear.disabled || !canConfirm();
    }

    async function save() {
      if (!canConfirm() || (!local.checked && !remote.checked) || !field.isConnected) return;
      if (!pendingMemoConflicts().some((item) => sameNotes(conflict, item))) {
        update();
        return;
      }
      saving = true;
      field.disabled = true;
      update();
      try {
        await choosePendingMemo(conflict, local.checked ? 'local' : 'remote');
      } catch {
        result.textContent = uiText(
          '選択を確定できませんでした。もう一度確認してください。',
          'Could not confirm your selection. Review the notes again.',
        );
      } finally {
        saving = false;
        field.disabled = false;
        update();
      }
    }
    return { field, conflict, refresh, result };
  }

  function update() {
    const { pendingMemoCount = 0, status } = library.sync;
    element.hidden = isDemo || !pendingMemoCount || !['connected', 'syncing', 'error'].includes(status);
    if (element.hidden) expanded = false;
    toggle.textContent = expanded
      ? uiText('比較を閉じる', 'Close comparison')
      : uiText('メモを比較（{0}件）', 'Compare notes ({0})', String(pendingMemoCount));
    toggle.setAttribute('aria-expanded', String(expanded));
    list.hidden = !expanded;
    if (!expanded) {
      rows.clear();
      list.replaceChildren();
      return;
    }

    // 接続状態だけが変わるときは、選択・フォーカス・スクロール位置を維持する。
    if (!list.firstChild)
      list.append(
        el(
          'p',
          'field-hint',
          uiText(
            '確定すると、選んだメモをこの端末に保存し、次の同期でクラウドに反映します。',
            'The note you confirm is saved on this device and sent to the cloud on the next sync.',
          ),
        ),
      );
    const current = new Map(pendingMemoConflicts().map((item) => [item.id, item]));
    for (const [id, row] of rows) {
      if (!current.has(id)) {
        row.field.remove();
        rows.delete(id);
      }
    }
    for (const [id, item] of current) {
      const row = rows.get(id);
      if (row && sameNotes(row.conflict, item)) {
        row.refresh();
        continue;
      }
      const next = comparison(item);
      if (row) {
        row.field.replaceWith(next.field);
        next.result.textContent = uiText(
          'メモの状態が変わりました。もう一度確認してください。',
          'The notes changed. Review them again.',
        );
      } else list.append(next.field);
      rows.set(id, next);
      next.refresh();
    }
  }
  return { element, update };
}
