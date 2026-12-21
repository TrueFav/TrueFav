import { webext } from '../lib/extension';
import { uiText } from '../lib/i18n';
import { normalizeSidePanelSettings, sidePanelCandidates, type SidePanelSettings } from '../lib/side-panel';
import type { Favorite } from '../lib/types';
import { button, el } from './elements';
import { panelUpdates } from './dialogs';
import { actionKey, createPanelFilters, filterError, filterKey } from './side-panel-filters';

export function sidePanelPreferences(container: HTMLElement, posts: Favorite[]) {
  const api = webext();
  if (!api?.sidePanel || api.runtime.getManifest().side_panel?.default_path !== 'side-panel.html') return;
  const box = el('section', 'side-panel-preferences');
  const head = el('div', 'panel-preferences-head');
  const status = el('div', '');
  status.setAttribute('role', 'status');
  const openError = () => {
    status.textContent = uiText('サイドパネルを開けませんでした。', 'Couldn’t open the side panel.');
  };
  // ユーザーが押した瞬間に起動できるようウィンドウ番号を先に調べる。
  let windowId: number | undefined;
  const open = button(
    uiText('サイドパネルを開く', 'Open side panel'),
    'button secondary',
    () => {
      if (windowId === undefined) return openError();
      status.textContent = '';
      void api.sidePanel.open({ windowId }).catch(openError);
    },
    'external',
  );
  open.disabled = true;
  void api.windows.getCurrent().then((w) => {
    if (w.id == null || w.incognito) return openError();
    windowId = w.id;
    open.disabled = false;
  }, openError);
  head.append(el('strong', '', uiText('サイドパネル', 'Side panel')), open);
  const toggle = el('label', 'setting-row');
  const check = el('input', 'switch');
  check.type = 'checkbox';
  toggle.append(
    el(
      'strong',
      '',
      uiText('ツールバーのアイコンからサイドパネルを開く', 'Open the side panel from the toolbar icon'),
    ),
    check,
  );
  const group = el('fieldset');
  group.disabled = true;
  function render(settings: SidePanelSettings) {
    controls.update(settings, sidePanelCandidates(posts, settings, { limit: 0 }));
  }
  const save = async (key: string, value: SidePanelSettings | boolean) => {
    status.textContent = '';
    try {
      await api.storage.local.set({ [key]: value });
    } catch {
      status.textContent = filterError();
      await load();
    }
  };
  const controls = createPanelFilters((settings) => {
    render(settings);
    void save(filterKey, settings);
  });
  check.onchange = () => void save(actionKey, check.checked);
  async function load() {
    try {
      const saved = await api.storage.local.get([filterKey, actionKey]);
      check.checked = saved[actionKey] === true;
      render(normalizeSidePanelSettings(saved[filterKey]));
      group.disabled = false;
    } catch {
      status.textContent = filterError();
    }
  }
  group.append(
    toggle,
    controls.fields,
    el(
      'small',
      '',
      uiText(
        'ここで選んだ条件はサイドパネルだけに適用されます。保存する内容は変わりません。',
        'These filters only affect the side panel. They do not change what gets saved.',
      ),
    ),
  );
  box.append(head, group, status);
  container.append(box);
  const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area !== 'local') return;
    if (changes[actionKey]) check.checked = changes[actionKey].newValue === true;
    if (changes[filterKey]) render(normalizeSidePanelSettings(changes[filterKey].newValue));
  };
  api.storage.onChanged.addListener(onChange);
  panelUpdates.stopPanelPreferences = () => api.storage.onChanged.removeListener(onChange);
  void load();
}
