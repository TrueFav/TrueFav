import { webext } from '../lib/extension';
import { uiText } from '../lib/i18n';
import {
  panelPresets,
  presetLimit,
  presetName,
  presetNameLength,
  presetQueryLength,
  presetsKey,
  type PanelPreset,
} from '../lib/panel-presets';
import type { SidePanelSettings } from '../lib/side-panel';
import { el, button, iconButton } from './elements';
import { filterError } from './side-panel-filters';

export function createPanelPresets(
  read: () => Pick<PanelPreset, 'filters' | 'query'>,
  apply: (settings: SidePanelSettings, text: string) => void,
) {
  const api = webext();
  let items: PanelPreset[] = [];
  const title = uiText('保存した絞り込み', 'Saved filters');
  const picker = el('div', 'preset-picker');
  const select = el('select');
  select.setAttribute('aria-label', title);
  const remove = iconButton(uiText('この絞り込みを削除', 'Delete saved filter'), 'trash', () => {
    confirm.hidden = false;
    cancel.focus();
  });
  const confirm = el('div', 'preset-confirm');
  const cancel = button(uiText('キャンセル', 'Cancel'), '', () => {
    confirm.hidden = true;
    remove.focus();
  });
  const erase = button(uiText('削除する', 'Delete'), '', () => void update(select.value));
  confirm.append(
    el('span', '', uiText('保存した条件を削除しますか？', 'Delete this saved filter?')),
    cancel,
    erase,
  );
  picker.append(select, remove, confirm);
  picker.hidden = true;
  const form = el('form', 'preset-save');
  const name = el('input');
  name.autocomplete = 'off';
  name.maxLength = presetNameLength;
  name.placeholder = uiText('絞り込みの名前', 'Filter name');
  name.setAttribute('aria-label', name.placeholder);
  name.required = true;
  const query = el('input');
  query.type = 'checkbox';
  const include = el('label');
  include.append(query, uiText('検索語も保存', 'Include search text'));
  const save = button(uiText('この端末に保存', 'Save on this device'), 'preset-submit');
  save.type = 'submit';
  const message = el('small', 'preset-status');
  message.setAttribute('role', 'status');
  const heading = el('strong', '', uiText('名前を付けて保存', 'Save filters by name'));
  form.append(heading, name, include, save);
  form.oninput = () => {
    message.textContent = '';
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    void update();
  };
  select.onchange = () => {
    message.textContent = '';
    const entry = items.find((row) => row.id === select.value);
    if (entry) apply(entry.filters, entry.query);
    sync();
  };

  let lastQuery = '';
  function sync() {
    const current = read();
    const key = JSON.stringify(current.filters);
    const matches = (p: PanelPreset) => p.query === current.query && JSON.stringify(p.filters) === key;
    const match = items.find((p) => p.id === select.value && matches(p)) ?? items.find(matches);
    const value = match?.id ?? '';
    if (select.value !== value) confirm.hidden = true;
    select.value = value;
    select.title = match?.name ?? title;
    remove.hidden = !match;
    include.hidden = !current.query;
    if (lastQuery !== current.query) query.checked = false;
    lastQuery = current.query;
  }
  function show(value: unknown) {
    items = panelPresets(value);
    confirm.hidden = true;
    select.replaceChildren(new Option(title, ''), ...items.map((row) => new Option(row.name, row.id)));
    select.options[0].disabled = true;
    picker.hidden = !items.length;
    sync();
  }
  let busy = false;
  async function update(deleteId?: string) {
    if (busy) return;
    const state = read();
    const text = query.checked ? state.query : '';
    const label = presetName(name.value);
    if (
      deleteId === undefined &&
      (!label || label.length > presetNameLength || text.length > presetQueryLength)
    ) {
      message.textContent = uiText(
        '名前は48文字以内、検索語は512文字以内で入力してください。',
        'Use 1–48 characters for the name and up to 512 for search text.',
      );
      return;
    }
    message.textContent = '';
    busy = save.disabled = erase.disabled = true;
    try {
      await navigator.locks.request(presetsKey, async () => {
        const stored = await api.storage.local.get(presetsKey);
        const rows = panelPresets(stored[presetsKey]);
        if (deleteId !== undefined) {
          const keep = rows.filter((row) => row.id !== deleteId);
          if (keep.length !== rows.length) await api.storage.local.set({ [presetsKey]: keep });
          show(keep);
          message.textContent = uiText('絞り込みを削除しました。', 'Saved filter deleted.');
          return;
        }
        if (rows.some((row) => row.name.toLowerCase() === label.toLowerCase())) {
          message.textContent = uiText('別の名前を付けてください。', 'Choose a different name.');
          return;
        }
        if (rows.length >= presetLimit) {
          message.textContent = uiText('絞り込みは30件まで保存できます。', 'You can save up to 30 filters.');
          return;
        }
        rows.unshift({ id: crypto.randomUUID(), name: label, query: text, filters: state.filters });
        await api.storage.local.set({ [presetsKey]: rows });
        show(rows);
        name.value = '';
        query.checked = false;
        message.textContent = uiText('絞り込みを保存しました。', 'Filter saved.');
      });
    } catch {
      message.textContent = filterError();
    } finally {
      busy = save.disabled = erase.disabled = false;
    }
  }
  let changed = false;
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[presetsKey]) return;
    changed = true;
    try {
      show(changes[presetsKey].newValue);
    } catch {
      message.textContent = filterError();
    }
  });
  void api.storage.local
    .get(presetsKey)
    .then((data) => {
      if (!changed) show(data[presetsKey]);
    })
    .catch(() => {
      message.textContent = filterError();
    });
  return { picker, form, message, sync };
}
