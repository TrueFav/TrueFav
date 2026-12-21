import { uiText } from '../lib/i18n';
import { sidebarAccessIds, sidebarAccessKey } from '../lib/sidebar-access';
import { button, el } from './elements';
import { filterError } from './side-panel-filters';

export function createSidebarAccess(api: typeof chrome) {
  const section = el('details', 'sidebar-access');
  const summary = el('summary', '', uiText('他の拡張から開く', 'Open from other extensions'));
  const count = el('span');
  count.setAttribute('aria-live', 'polite');
  summary.append(count);
  const guide = el(
    'p',
    'panel-guide',
    uiText(
      'TrueFavの呼び出しに対応した、信頼できる拡張機能だけを追加してください。許可すると、TrueFavがアクセスできるタブでサイドバーを開けます。カードの内容は渡しません。',
      'Only add trusted extensions that support TrueFav. They can open the sidebar in tabs TrueFav can access. They won’t receive your saved cards.',
    ),
  );
  const hint = el(
    'p',
    'panel-guide',
    uiText(
      'chrome://extensions で対象の拡張機能の「詳細」を開き、アドレスの「id=」に続く32文字をコピーしてください。',
      'Open the extension’s Details at chrome://extensions and copy the 32 letters after “id=” in the address bar.',
    ),
  );
  hint.id = 'sidebar-access-hint';
  const fields = el('fieldset');
  const form = el('form');
  const input = el('input', 'text-input');
  input.id = 'sidebar-access-id';
  input.dir = 'ltr';
  input.autocomplete = 'off';
  input.autocapitalize = 'off';
  input.spellcheck = false;
  const label = el('label', '', uiText('拡張機能ID', 'Extension ID'));
  label.htmlFor = input.id;
  const add = button(uiText('追加して許可', 'Add and allow'), 'button secondary small');
  add.type = 'submit';
  const status = el('div');
  status.id = 'sidebar-access-status';
  status.setAttribute('role', 'status');
  input.setAttribute('aria-describedby', hint.id + ' ' + status.id);
  const list = el('ul');
  form.append(input, add);
  fields.append(label, form, status, list);
  section.append(summary, guide, hint, fields);

  function update(raw: unknown) {
    const ids = sidebarAccessIds(raw, api.runtime.id);
    count.textContent = uiText('許可済み {0}件', 'Allowed ({0})', ids.length);
    list.replaceChildren(
      ...ids.map((id) => {
        const row = el('li');
        const remove = button(
          uiText('許可を解除', 'Revoke access'),
          'button small text-button',
          () => void change(id, false),
        );
        remove.setAttribute(
          'aria-label',
          uiText('拡張機能 {0} の許可を解除', 'Revoke access for extension {0}', id),
        );
        row.append(el('code', '', id), remove);
        return row;
      }),
    );
  }

  function invalid(message: string) {
    input.setAttribute('aria-invalid', 'true');
    status.textContent = message;
  }
  input.oninput = () => {
    input.removeAttribute('aria-invalid');
    status.textContent = '';
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    const id = input.value.trim().toLowerCase();
    input.value = id;
    if (!/^[a-p]{32}$/.test(id)) {
      invalid(
        uiText('a〜pの英字32文字でIDを入力してください。', 'Enter a 32-letter ID using only a through p.'),
      );
      input.focus();
      return;
    }
    void change(id, true);
  };

  async function change(id: string, allow: boolean) {
    if (fields.disabled) return;
    fields.disabled = true;
    input.removeAttribute('aria-invalid');
    status.textContent = '';
    try {
      // 別の一覧で解除した許可を古い表示から復活させない。変更直前に端末の最新値を読む。
      await navigator.locks.request(sidebarAccessKey, async () => {
        const saved = await api.storage.local.get(sidebarAccessKey);
        const ids = sidebarAccessIds(saved[sidebarAccessKey], api.runtime.id);
        if (allow && ids.includes(id))
          return invalid(
            uiText('この拡張機能はすでに許可されています。', 'This extension is already allowed.'),
          );
        const next = allow ? sidebarAccessIds([...ids, id], api.runtime.id) : ids.filter((x) => x !== id);
        if (allow && !next.includes(id))
          return invalid(uiText('この拡張機能のIDは追加できません。', 'This extension ID can’t be added.'));
        await api.storage.local.set({ [sidebarAccessKey]: next });
        if (allow) input.value = '';
      });
    } catch {
      status.textContent = filterError();
    } finally {
      fields.disabled = false;
      if (document.activeElement === document.body || section.contains(document.activeElement)) input.focus();
    }
  }
  return { section, update };
}
