import { showNewTabPins } from '../lib/new-tab-pins';
import { uiText } from '../lib/i18n';
import { normalizePagePanelHide, pagePanelHideKey, pagePanelKey, pageRailOptions } from '../lib/page-panel';
import { pagePanelAutoEnabled, pagePanelAutoKey, setPagePanelAuto } from '../lib/page-panel-auto';
import { sidebarAccessKey } from '../lib/sidebar-access';
import {
  newTabKey,
  newTabUnifiedKey,
  showSidebarPinsKey,
  normalizeSidePanelSettings,
  sidePanelCandidates,
  type SidePanelSettings,
} from '../lib/side-panel';
import type { Favorite } from '../lib/types';
import { el, icon } from './elements';
import { createSidebarAccess } from './sidebar-access';
import { createPanelFilters, filterError, filterKey } from './side-panel-filters';

export function sidePanelPreferences(container: HTMLElement, posts: Favorite[], api: typeof chrome) {
  const box = el('details', 'side-panel-preferences');
  const heading = el('summary', 'panel-preferences-head');
  const title = el('strong', '', uiText('サイドバー', 'Sidebar'));
  title.id = 'panel-preferences-title';
  const status = el('div');
  status.setAttribute('role', 'status');
  const caption = el('span');
  caption.append(
    title,
    el(
      'small',
      '',
      uiText('ツールバーの動作、自動表示、新しいタブ', 'Toolbar behavior, automatic display and new tabs'),
    ),
  );
  heading.append(caption, icon('chevron'));
  const choices = el('div', 'panel-placement');
  choices.setAttribute('role', 'radiogroup');
  choices.setAttribute('aria-label', uiText('ツールバーのアイコン', 'Toolbar icon'));
  const choice = (value: 'library' | 'page', label: string, hint: string) => {
    const row = el('label');
    const radio = el('input');
    radio.type = 'radio';
    radio.name = pagePanelKey;
    radio.value = value;
    radio.onchange = () => {
      if (radio.checked) void changePlacement(value === 'page');
    };
    const caption = el('span');
    const description = el('small', '', hint);
    description.id = 'panel-placement-' + value;
    radio.setAttribute('aria-label', label);
    radio.setAttribute('aria-describedby', description.id);
    caption.append(el('strong', '', label), description);
    row.append(radio, caption);
    choices.append(row);
    return radio;
  };
  const page = choice(
    'page',
    uiText('ページ内サイドバー', 'In-page sidebar'),
    uiText(
      'ページの右端に重ねて表示します。左端をドラッグして幅を変えられます。',
      'Overlays the right side of the page. Drag the left edge to resize it.',
    ),
  );
  const library = choice(
    'library',
    uiText('TrueFavの一覧', 'TrueFav library'),
    uiText('保存したカードの一覧を直接開きます。', 'Open your saved cards directly.'),
  );
  const option = (key: string, title: string, change = (enabled: boolean) => save(key, enabled)) => {
    const row = el('label', 'setting-row');
    const input = el('input', 'switch');
    input.type = 'checkbox';
    input.name = key;
    input.onchange = () => void change(input.checked);
    row.append(el('strong', '', title), input);
    return { row, input };
  };
  const auto = option(
    pagePanelAutoKey,
    uiText('全サイトでサイドバーを自動で開く', 'Open the sidebar automatically on all sites'),
    changeAuto,
  );
  const autoStatus = el('div');
  autoStatus.setAttribute('role', 'status');
  const permission = el(
    'p',
    'panel-guide',
    uiText(
      '対応するページを読み込むとサイドバーが開きます。手動で閉じたあとは、アイコンで開き直すまで新しいページでも自動表示を休止します。すべてのHTTP・HTTPSサイトでデータを読み取り、変更する権限が必要です。開いているページは再読み込みしてください。',
      'The sidebar opens when a supported page loads. Closing it manually pauses automatic display even on new pages until you reopen it from the toolbar. This requires permission to read and change data on all HTTP and HTTPS sites. Reload pages that are already open.',
    ),
  );
  permission.id = 'page-panel-permission';
  auto.input.setAttribute('aria-describedby', permission.id);
  const revoke = el(
    'p',
    'panel-guide',
    uiText(
      'オフにしてもChromeの権限は残ります。権限も外すには、Chromeの「拡張機能を管理」→ TrueFavの「詳細」→「サイトへのアクセス」を「クリックされた場合のみ」に変更します。ほかの連携で再許可が必要になる場合があります。',
      'Turning this off keeps Chrome’s permissions. To restrict access, go to Manage extensions → TrueFav → Details → Site access and choose On click. Other integrations may need permission again.',
    ),
  );
  const guide = el(
    'p',
    'panel-guide',
    uiText(
      'TrueFavアイコンを押すと、アクセスを許可したタブでまとめて開きます。もう一度押すか「×」を押すと、同じChromeプロファイルの全タブで閉じます。',
      'Click the TrueFav toolbar icon to open the sidebar in all tabs TrueFav can access. Click again or use × to close it across this Chrome profile.',
    ),
  );
  // 保存値が0なら自動非表示はオフ。設定画面を開いている間は、再びオンにしても入力値を保つ。
  let lastDelay = 5;
  const hide = option(
    pagePanelHideKey,
    uiText('ポインターがサイドバーから離れたら自動で隠す', 'Auto-hide when the pointer leaves the sidebar'),
    (enabled) => {
      const value = enabled ? lastDelay : 0;
      showDelay(value);
      return save(pagePanelHideKey, value);
    },
  );
  const delay = el('label', 'panel-hide-delay');
  delay.id = 'page-panel-hide-delay';
  hide.input.setAttribute('aria-controls', delay.id);
  const delayGuide = el(
    'p',
    'panel-guide',
    uiText(
      '指定した秒数が経つと、そのタブだけでサイドバーが隠れます。',
      'After the delay, the sidebar hides only in that tab.',
    ),
  );
  delayGuide.id = 'page-panel-delay-guide';
  hide.input.setAttribute('aria-describedby', delayGuide.id);
  const seconds = el('input', 'text-input');
  seconds.id = 'page-panel-hide-seconds';
  seconds.type = 'number';
  seconds.inputMode = 'numeric';
  seconds.min = '1';
  seconds.max = String(pageRailOptions.maxSeconds);
  seconds.step = '1';
  delay.append(uiText('隠すまでの秒数（1〜{0}秒）', 'Delay in seconds (1–{0})', seconds.max), seconds);
  function showDelay(value: unknown) {
    const n = normalizePagePanelHide(value);
    if (n) lastDelay = n;
    hide.input.checked = !!n;
    seconds.disabled = delay.hidden = !n;
    seconds.value = String(lastDelay);
  }
  seconds.onchange = () => {
    if (!hide.input.checked) return;
    const n = normalizePagePanelHide(seconds.valueAsNumber);
    if (!n) {
      seconds.value = String(lastDelay);
      status.textContent = uiText(
        '秒数は1〜{0}の整数で指定してください。元の値に戻しました。',
        'Enter a whole number from 1 to {0}. The previous delay has been restored.',
        seconds.max,
      );
      return;
    }
    lastDelay = n;
    void save(pagePanelHideKey, n);
  };
  seconds.onkeydown = (event) => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      seconds.blur();
    }
  };
  const pageOptions = el('div', 'panel-page-options');
  pageOptions.append(guide, hide.row, delay, delayGuide, auto.row, autoStatus, permission, revoke);
  const sidebarPins = option(
    showSidebarPinsKey,
    uiText('サイドバーにピン留めを表示', 'Show pinned cards in the sidebar'),
  );
  const showPins = option(
    newTabKey,
    uiText('新しいタブにピン留めを表示', 'Show pinned cards on new tabs'),
    async (enabled) => {
      status.textContent = '';
      try {
        await api.storage.local.set({ [newTabKey]: enabled, [newTabUnifiedKey]: enabled });
      } catch {
        status.textContent = filterError();
        await load();
      }
    },
  );
  const permissions: Record<string, unknown> = {};
  function updateConsent() {
    showPins.input.checked = showNewTabPins(permissions);
  }
  const group = el('fieldset');
  group.disabled = true;
  function showPlacement(inPage: boolean) {
    library.checked = !inPage;
    page.checked = inPage;
    pageOptions.hidden = !inPage;
  }
  async function changePlacement(inPage: boolean) {
    // 選んだラジオボタンにキーボードのフォーカスを残す。
    const other = inPage ? library : page;
    other.disabled = auto.input.disabled = true;
    status.textContent = autoStatus.textContent = '';
    try {
      // 一覧を選んだあと、次回の切り替えで自動表示が勝手に再開しないようにする。
      if (!inPage) await setPagePanelAuto(api, false);
      await api.storage.local.set({ [pagePanelKey]: inPage });
      showPlacement(inPage);
    } catch {
      status.textContent = filterError();
      await load();
    } finally {
      other.disabled = auto.input.disabled = false;
    }
  }
  // 保存した設定だけでなくChrome側の権限も反映する。古い確認結果は使わない。
  let revision = 0;
  async function refreshAuto() {
    const current = ++revision;
    try {
      const enabled = await pagePanelAutoEnabled(api);
      if (current !== revision) return;
      auto.input.checked = enabled;
      if (enabled) autoStatus.textContent = '';
    } catch {
      if (current === revision) autoStatus.textContent = filterError();
    }
  }
  async function changeAuto(enabled: boolean) {
    const focused = document.activeElement === auto.input;
    autoStatus.textContent = '';
    group.disabled = true;
    try {
      // 初回の許可画面が出せるよう、クリックから他の非同期処理を挟まない。
      if (!(await setPagePanelAuto(api, enabled))) {
        autoStatus.textContent = enabled
          ? uiText(
              '自動表示を有効にできませんでした。Chromeで全サイトへのアクセスを許可してください。',
              'Couldn’t turn on automatic display. Allow access to all sites in Chrome.',
            )
          : filterError();
      }
    } catch {
      autoStatus.textContent = filterError();
    } finally {
      await refreshAuto();
      group.disabled = false;
      if (focused && document.activeElement === document.body) auto.input.focus({ preventScroll: true });
    }
  }
  function render(settings: SidePanelSettings) {
    controls.update(settings, sidePanelCandidates(posts, settings, { limit: 0 }));
  }
  const save = async (key: string, value: SidePanelSettings | boolean | number) => {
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
  const access = createSidebarAccess(api);
  async function load() {
    try {
      await refreshAuto();
      const saved = await api.storage.local.get([
        filterKey,
        newTabKey,
        newTabUnifiedKey,
        showSidebarPinsKey,
        pagePanelKey,
        pagePanelHideKey,
        sidebarAccessKey,
      ]);
      access.update(saved[sidebarAccessKey]);
      showDelay(saved[pagePanelHideKey]);
      showPlacement(saved[pagePanelKey] !== false);
      permissions[newTabKey] = saved[newTabKey];
      sidebarPins.input.checked = saved[showSidebarPinsKey] !== false;
      permissions[newTabUnifiedKey] = saved[newTabUnifiedKey];
      updateConsent();
      render(normalizeSidePanelSettings(saved[filterKey]));
      group.disabled = false;
    } catch {
      status.textContent = filterError();
    }
  }
  pageOptions.append(
    sidebarPins.row,
    el(
      'small',
      '',
      uiText(
        '一覧でピン留めしたリンクとメモを上に表示します。並べ替えは一覧で行います。',
        'Show pinned links and notes first. Change their order in the library.',
      ),
    ),
    controls.fields,
    access.section,
  );
  group.append(el('span', '', uiText('ツールバーのアイコン', 'Toolbar icon')), choices, pageOptions);
  group.append(
    el('strong', '', uiText('新しいタブでTrueFavを使う', 'Use TrueFav on new tabs')),
    el(
      'small',
      '',
      uiText(
        '別の拡張「TrueFav New Tab」を追加すると、新しいタブから一覧を開いたり検索したりできます。元に戻すにはChromeの拡張機能の管理で専用拡張をオフにします。',
        'Install the separate TrueFav New Tab extension to open or search your library from new tabs. Disable it in Chrome’s extension manager to restore your previous page.',
      ),
    ),
    showPins.row,
    el(
      'small',
      '',
      uiText(
        'メインのピン留めだけが対象です。専用拡張にはタイトルと、リンクのURLまたはメモを開くための識別情報を渡します。メモの本文やファイルは渡しません。メモの表示にはTrueFav New Tab 1.1.3以降が必要です。',
        'Only pins from Main are shown. The companion receives titles and link URLs or a reference for opening a note. Note contents and files stay private. Notes require TrueFav New Tab 1.1.3 or later.',
      ),
    ),
  );
  box.append(heading, status, group);
  container.append(box);
  const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area !== 'local') return;
    if (changes[pagePanelKey]) showPlacement(changes[pagePanelKey].newValue !== false);
    if (changes[pagePanelHideKey]) showDelay(changes[pagePanelHideKey].newValue);
    if (changes[pagePanelAutoKey]) void refreshAuto();
    if (changes[newTabKey]) permissions[newTabKey] = changes[newTabKey].newValue;
    if (changes[newTabUnifiedKey]) permissions[newTabUnifiedKey] = changes[newTabUnifiedKey].newValue;
    if (changes[newTabKey] || changes[newTabUnifiedKey]) updateConsent();
    if (changes[showSidebarPinsKey])
      sidebarPins.input.checked = changes[showSidebarPinsKey].newValue !== false;
    if (changes[filterKey]) render(normalizeSidePanelSettings(changes[filterKey].newValue));
    if (changes[sidebarAccessKey]) access.update(changes[sidebarAccessKey].newValue);
  };
  api.storage.onChanged.addListener(onChange);
  const refreshPermissions = (change: chrome.permissions.Permissions) => {
    if (change.origins?.length) void refreshAuto();
  };
  api.permissions.onRemoved.addListener(refreshPermissions);
  api.permissions.onAdded.addListener(refreshPermissions);
  showPlacement(true);
  void load();
  return () => {
    api.storage.onChanged.removeListener(onChange);
    api.permissions.onRemoved.removeListener(refreshPermissions);
    api.permissions.onAdded.removeListener(refreshPermissions);
  };
}
