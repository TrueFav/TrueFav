import { searchRanking, setSearchRanking } from '../lib/repository';
import { rankingKey } from '../lib/search-ranking';
import { uiText } from '../lib/i18n';
import {
  newTabSuggestionsKey,
  openTabsEnabled,
  openTabsKey,
  webSearchEnabled,
  webSearchKey,
} from '../lib/quick-search';
import { button, el, icon } from './elements';

export function quickSearchSettings(container: HTMLElement, api: typeof chrome) {
  const section = el('details', 'quick-search-settings');
  const summary = el('summary', 'panel-preferences-head');
  const caption = el('span');
  const shortcut = el('small');
  caption.append(el('strong', '', uiText('クイック検索', 'Quick search')), shortcut);
  summary.append(caption, icon('chevron'));

  const guide = (text: string) => el('p', 'panel-guide', text);
  const keys = guide('');
  keys.id = 'quick-search-shortcuts-help';
  keys.setAttribute('aria-live', 'polite');
  const editShortcut = button(
    uiText('ショートカットを変更', 'Change shortcut'),
    'button secondary small',
    () => void openShortcuts(),
    'external',
  );
  editShortcut.id = 'quick-search-shortcuts';
  editShortcut.setAttribute('aria-describedby', keys.id);
  const places = guide(
    uiText(
      'サイドバー、ショートカット、新しいタブ、アドレスバー（tf と入力して Tab）で使えます。TrueFavの一覧では常に保存済みのデータだけを検索します。',
      'Use the sidebar, the keyboard shortcut, a new tab or the address bar (type tf and press Tab). Your TrueFav library always searches saved items only.',
    ),
  );
  const fields = el('fieldset');
  fields.disabled = true;
  const status = el('div');
  status.setAttribute('role', 'status');
  function option(id: string, title: string, text: string) {
    const row = el('label', 'setting-row');
    const input = el('input', 'switch');
    input.id = id;
    input.type = 'checkbox';
    input.onchange = () => void change(input);
    const note = guide(text);
    note.id = id + '-help';
    input.setAttribute('aria-describedby', note.id);
    row.append(el('strong', '', title), input);
    fields.append(row, note);
    return input;
  }
  const web = option(
    'quick-search-web',
    uiText('Web検索と統合', 'Include web search'),
    uiText(
      '初期設定ではTrueFav内だけを検索します。オンにするとChromeの検索権限を求めます。候補を選ばずにEnterを押すと、URLは直接開き、それ以外はChromeの既定の検索エンジンに送ります。',
      'By default, TrueFav searches only your saved items. Turning this on requests Chrome’s search permission. Press Enter without choosing a suggestion to open a URL directly or send other text to Chrome’s default search engine.',
    ),
  );
  fields.append(
    guide(
      uiText(
        '候補を選ぶとWeb検索は行いません。アドレスバー以外ではShift+EnterでTrueFav内だけを検索できます。アドレスバーの入力はChromeの設定に従って処理されます。',
        'Choosing a suggestion skips web search. Outside the address bar, Shift+Enter searches only TrueFav. Chrome handles address bar input according to its own settings.',
      ),
    ),
  );
  const tabs = option(
    'quick-search-tabs',
    uiText('開いているタブを候補に表示', 'Suggest open tabs'),
    uiText(
      'Chromeでタブへのアクセスを許可すると、タイトルとURLをこの端末内で照合します。シークレットタブは対象外です。候補を選ぶとそのタブに移動します。Web検索がオフでも使えます。',
      'Allow access to Chrome tabs to match titles and URLs on this device. Incognito tabs are excluded. Choose a suggestion to switch to that tab. This works even with web search off.',
    ),
  );
  const suggestions = option(
    'quick-search-new-tab',
    uiText('新しいタブに検索候補を表示', 'Show search suggestions on new tabs'),
    uiText(
      'オンにすると候補のタイトルとURLをTrueFav New Tab 1.1.0以降に渡します。「開いているタブを候補に表示」もオンのときだけ、タブの候補と切り替え用のタブ番号も渡します。固定リンクとWeb検索は別に設定できます。',
      'Turning this on shares suggested titles and URLs with TrueFav New Tab 1.1.0 or later. It receives open tab suggestions and the IDs needed to switch tabs only if “Suggest open tabs” is also on. Pinned links and web search have separate settings.',
    ),
  );
  const prioritize = option(
    'quick-search-ranking',
    uiText('よく開くリンク・最近開いたリンクを優先', 'Prioritize frequent and recent links'),
    uiText(
      '検索窓、サイドバー、アドレスバーの tf から選んだ保存リンクのID・回数・最終日時を、この端末に最大200件記録します。検索語は記録しません。固定リンクの順序は変わりません。オフにすると記録を削除します。',
      'On this device, keep the ID, count and last open time for up to 200 saved links you select in Quick search, the sidebar or tf in the address bar. Search terms are never recorded. Pinned links keep their order. Turn this off to clear these records.',
    ),
  );
  section.append(summary, editShortcut, keys, places, fields, status);
  container.append(section);

  let active = true;
  let commandRevision = 0;
  async function openShortcuts() {
    try {
      await api.tabs.create({ url: 'chrome://extensions/shortcuts' });
    } catch {
      if (!active) return;
      ++commandRevision;
      keys.textContent = uiText(
        '設定を開けませんでした。Chromeのアドレスバーに chrome://extensions/shortcuts と入力して、TrueFavのショートカットを変更してください。',
        'Couldn’t open settings. Enter chrome://extensions/shortcuts in Chrome’s address bar to change the TrueFav shortcut.',
      );
    }
  }
  async function refreshShortcut() {
    // 推奨キーがほかの拡張と競合している場合もあるので、現在の割り当てを表示する。
    const revision = ++commandRevision;
    try {
      const commands = await api.commands.getAll();
      if (!active || revision !== commandRevision) return;
      const command = commands.find((command) => command.name === 'quick-search');
      const assigned = command?.shortcut;
      // TrueFavとChromeの表示言語が違う場合も、遷移先に表示される項目名で案内する。
      const label =
        command?.description || api.i18n?.getMessage('quickSearch') || uiText('クイック検索', 'Quick search');
      shortcut.textContent = assigned
        ? uiText('ショートカット　{0}', 'Keyboard shortcut · {0}', assigned)
        : uiText('ショートカット未設定', 'No keyboard shortcut assigned');
      keys.textContent = assigned
        ? uiText(
            'Chromeの「{0}」で使いたいキーを指定してください。',
            'In Chrome, choose a shortcut for “{0}”.',
            label,
          )
        : uiText(
            'Chromeの「{0}」にキーを割り当ててください。推奨は Alt+Shift+F です。',
            'In Chrome, assign a shortcut to “{0}”. We recommend Alt+Shift+F.',
            label,
          );
    } catch {
      if (!active || revision !== commandRevision) return;
      shortcut.textContent = '';
      keys.textContent = uiText(
        'ショートカットは chrome://extensions/shortcuts で確認できます。',
        'Check the shortcut at chrome://extensions/shortcuts.',
      );
    }
  }

  async function setPermission(name: 'search' | 'tabs', enabled: boolean) {
    const permission: chrome.permissions.Permissions = { permissions: [name] };
    const key = name === 'search' ? webSearchKey : openTabsKey;
    if (enabled) {
      // Chromeの許可画面を出せるよう、クリックからほかの非同期処理を挟まない。
      if (!(await api.permissions.request(permission))) {
        return name === 'search'
          ? uiText(
              '検索の許可がないため、Web検索はオフのままです。',
              'Web search stays off without search permission.',
            )
          : uiText(
              'タブへのアクセスが許可されていないため、開いているタブは候補に表示しません。',
              'Open tab suggestions stay off without access to tabs.',
            );
      }
      try {
        await api.storage.local.set({ [key]: true });
      } catch (error) {
        await api.permissions.remove(permission);
        throw error;
      }
    } else {
      // 設定の保存と権限の解除のうち、一方が失敗してももう一方で機能を止める。
      try {
        await api.storage.local.set({ [key]: false });
      } finally {
        await api.permissions.remove(permission);
      }
      if (await api.permissions.contains(permission)) {
        return name === 'search'
          ? uiText(
              'Web検索はオフですが、Chromeの検索権限が残っています。',
              'Web search is off, but Chrome still grants search permission.',
            )
          : uiText(
              'タブの候補表示はオフですが、Chromeのタブへのアクセス権限が残っています。',
              'Open tab suggestions are off, but Chrome still allows access to tabs.',
            );
      }
    }
    return '';
  }

  let saving = false;
  let revision = 0;
  const failed = () =>
    uiText(
      'クイック検索の設定を確認できません。設定を開き直してください。',
      'Couldn’t verify quick search settings. Reopen settings.',
    );
  async function refresh(message = '') {
    if (!active || saving) return;
    const current = ++revision;
    try {
      const [webEnabled, tabsEnabled, stored, ranking] = await Promise.all([
        webSearchEnabled(api),
        openTabsEnabled(api),
        api.storage.local.get(newTabSuggestionsKey),
        searchRanking(),
      ]);
      if (!active || current !== revision) return;
      web.checked = webEnabled;
      tabs.checked = tabsEnabled;
      suggestions.checked = stored[newTabSuggestionsKey] === true;
      prioritize.checked = !!ranking;
      status.textContent = message;
      fields.disabled = false;
    } catch {
      if (!active || current !== revision) return;
      fields.disabled = true;
      status.textContent = failed();
    }
  }

  async function change(input: HTMLInputElement) {
    const focused = document.activeElement === input;
    const enabled = input.checked;
    ++revision;
    saving = fields.disabled = true;
    status.textContent = '';
    let message = '';
    try {
      if (input === prioritize) await setSearchRanking(enabled);
      else if (input === suggestions) await api.storage.local.set({ [newTabSuggestionsKey]: enabled });
      else message = await setPermission(input === web ? 'search' : 'tabs', enabled);
    } catch {
      message = uiText(
        '設定を変更できませんでした。現在の状態を確認してください。',
        'Couldn’t change the setting. Check its current state.',
      );
    } finally {
      saving = false;
      await refresh(message);
      if (active && focused && document.activeElement === document.body) input.focus({ preventScroll: true });
    }
  }

  const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && (changes[webSearchKey] || changes[openTabsKey] || changes[newTabSuggestionsKey]))
      void refresh();
  };
  const onPermission = (change: chrome.permissions.Permissions) => {
    if (change.permissions?.some((name) => name === 'search' || name === 'tabs')) void refresh();
  };
  api.storage.onChanged.addListener(onChange);
  const rankingChanges = new BroadcastChannel(rankingKey);
  rankingChanges.onmessage = () => void refresh();
  api.permissions.onAdded.addListener(onPermission);
  api.permissions.onRemoved.addListener(onPermission);
  window.addEventListener('focus', refreshShortcut);
  void refreshShortcut();
  void refresh();
  return () => {
    active = false;
    rankingChanges.close();
    api.storage.onChanged.removeListener(onChange);
    api.permissions.onAdded.removeListener(onPermission);
    api.permissions.onRemoved.removeListener(onPermission);
    window.removeEventListener('focus', refreshShortcut);
  };
}
