import { getCaptureActions, updateSettings } from '../lib/client';
import { sidebarSetupLabel } from '../lib/empty-library-text';
import { webext } from '../lib/extension';
import { uiText } from '../lib/i18n';
import { hasPagePanel, pagePanelKey } from '../lib/page-panel';
import { historyKey } from '../lib/quick-search';
import {
  enableGrantedSuggestions,
  historyDenied,
  historyDescription,
  historyOption,
  offersHistory,
} from '../lib/search-permissions';
import type { SidePanelMode } from '../lib/side-panel';
import { captureOrigins, socialInfo, type CaptureService, type SocialNetwork } from '../lib/social';
import {
  enableInitialSites,
  InitialPermissionsDenied,
  listSocialSites,
  socialStartKey,
} from '../lib/social-sites';
import { userErrorMessage } from '../lib/user-error';
import { toast } from './dialogs';
import { button, el } from './elements';
import { foldInitialOptions } from './first-use';
import { isDemo, library, web } from './library-state';
import { filterKey } from './side-panel-filters';
import { availableCaptureServices, siteLabel, siteTerms } from './social-options';
import './styles/social-start.css';

// 新規インストール直後の一覧にだけ表示。空の一覧や連携数だけで初回と判断しない。
export async function showSocialStart(main: HTMLElement) {
  if (web || isDemo || window !== window.top || library.loadFailed) return;
  const api = webext();
  if (!api?.storage?.local || !api.scripting?.registerContentScripts || !api.permissions?.request) return;
  const pending = async () => (await api.storage.local.get(socialStartKey))[socialStartKey] === true;
  if (!(await pending())) return;
  const services = availableCaptureServices();
  if (!services.length || (await listSocialSites()).length || !library.settings.captureEnabled) {
    await api.storage.local.remove(socialStartKey);
    return;
  }

  const panel = el('section', 'social-start');
  panel.setAttribute('aria-labelledby', 'social-start-title');
  panel.id = 'social-start';
  const hasPanel = hasPagePanel(api);
  const title = el(
    'h2',
    '',
    hasPanel ? sidebarSetupLabel() : uiText('よく使うSNSを選ぶ', 'Choose your social sites'),
  );
  title.id = 'social-start-title';
  panel.append(title);
  const sites = el('div', 'social-start-sites');
  let sidebar: HTMLInputElement | undefined;
  let siteIcons: HTMLInputElement | undefined;
  let history: HTMLInputElement | undefined;
  let mode: SidePanelMode = 'social';
  if (hasPanel) {
    const radio = (group: HTMLElement, id: string, checked: boolean, name: string, hint?: string) => {
      const row = el('label');
      const input = el('input');
      input.type = 'radio';
      input.name = group.id;
      input.value = id;
      input.checked = checked;
      const wording = el('span');
      wording.append(el('strong', '', name));
      if (hint) wording.append(el('small', '', hint));
      row.append(input, wording);
      group.append(row);
      return input;
    };
    const choices = el('div', 'social-start-options social-start-modes');
    choices.id = 'first-use';
    choices.setAttribute('role', 'radiogroup');
    choices.setAttribute('aria-labelledby', title.id);
    const option = (id: SidePanelMode, name: string, hint: string) => {
      const input = radio(choices, id, id === mode, name, hint);
      input.addEventListener('change', () => {
        if (!input.checked) return;
        mode = id;
        sites.hidden = id === 'bookmarks';
        notice.textContent = '';
      });
    };
    option(
      'bookmarks',
      uiText('ブックマーク中心', 'Bookmarks first'),
      uiText(
        'サイドバーにブックマークを表示します。Xを含むSNSの自動保存はオフです。',
        'The sidebar shows bookmarks. Automatic saving is off for all social sites, including X.',
      ),
    );
    option(
      'social',
      uiText('SNS中心', 'Social posts first'),
      uiText(
        'サイドバーにSNSの投稿を表示します。自動保存するSNSを選べます。',
        'The sidebar shows social posts. Choose which social sites to save from automatically.',
      ),
    );
    option(
      'all',
      uiText('両方使う', 'Use both'),
      uiText(
        'サイドバーにブックマークとSNSの投稿をまとめて表示します。',
        'The sidebar shows bookmarks and social posts together.',
      ),
    );
    // 表示する内容と、アイコンで開く画面は別々に選べる。
    const toolbar = el('div', 'social-start-options');
    toolbar.id = 'first-toolbar';
    const heading = el(
      'h3',
      '',
      uiText('ツールバーのアイコンで開く画面', 'What opens from the toolbar icon'),
    );
    heading.id = 'first-toolbar-title';
    toolbar.setAttribute('role', 'radiogroup');
    toolbar.setAttribute('aria-labelledby', heading.id);
    const hint = el(
      'small',
      '',
      uiText(
        'Chromeの拡張機能メニューでTrueFavを固定すると、アイコンをいつでも使えます。',
        'Pin TrueFav in Chrome’s Extensions menu to keep the icon on your toolbar.',
      ),
    );
    hint.id = 'first-toolbar-hint';
    toolbar.setAttribute('aria-describedby', hint.id);
    const toolbarIntro = el('div');
    toolbarIntro.append(heading, hint);
    toolbar.append(toolbarIntro);
    const setup = await api.storage.local.get([pagePanelKey, historyKey]);
    const inPage = setup[pagePanelKey] !== false;
    sidebar = radio(toolbar, 'sidebar', inPage, uiText('ページ内サイドバー', 'In-page sidebar'));
    radio(toolbar, 'library', !inPage, uiText('TrueFavの一覧', 'TrueFav library'));
    panel.append(choices, toolbar);
    // SNSの選択やツールバーの動作にかかわらず、一覧でも使える。
    const extras = el('div', 'social-start-options social-start-icons');
    function extra(value: string, label: string, hint: string) {
      const row = el('label');
      const input = el('input');
      input.type = 'checkbox';
      input.value = value;
      input.checked = true;
      const description = el('small', '', hint);
      description.id = 'first-' + value + '-hint';
      input.setAttribute('aria-label', label);
      input.setAttribute('aria-describedby', description.id);
      const caption = el('span');
      caption.append(el('strong', '', label), description);
      row.append(input, caption);
      extras.append(row);
      return input;
    }
    siteIcons = extra(
      'favicon',
      uiText('サイトのアイコンを表示', 'Show site icons'),
      uiText(
        '「選択を反映」でChromeの許可を求め、端末内のアイコンを一覧とサイドバーに表示します。',
        'Apply selection to ask Chrome for permission to show icons from this device in your library and sidebar.',
      ),
    );
    // 旧版で初回案内を保留していた場合や、設定画面で既に選択した場合には勧めない。
    if (setup[historyKey] === 'offer' && offersHistory(api))
      history = extra(
        'history',
        historyOption(),
        uiText(
          '「選択を反映」でChromeに履歴へのアクセス許可を求めます。',
          'Apply selection to ask Chrome for access to browsing history.',
        ) +
          ' ' +
          historyDescription(),
      );
    panel.append(extras);
    sites.append(el('h3', '', uiText('よく使うSNSを選ぶ', 'Choose your social sites')));
  }
  const prompt = el(
    'p',
    '',
    uiText(
      '「いいね」などをきっかけに保存できます。Xは最初からオンです。追加したサイトのアクセス許可は「選択を反映」を押したときに求めます。',
      'Save items when you like them or take another action. X is on by default. TrueFav asks for access to additional sites when you apply your selection.',
    ),
  );
  const grid = el('div', 'social-start-options');
  const picks = new Map<CaptureService, HTMLInputElement>();
  sites.append(prompt, grid);
  const triggers = await Promise.all(
    services.map((network) => getCaptureActions(network, captureOrigins[network])),
  );
  services.forEach((network, i) => {
    const row = el('label');
    const input = el('input');
    input.type = 'checkbox';
    input.value = network;
    input.checked = network === 'x';
    const info = socialInfo[network];
    const wording = el('span');
    const origin = captureOrigins[network];
    const name = siteLabel(network, origin, 'start');
    const actions = triggers[i].map((key) => info.labels[key]).join(' / ');
    wording.append(el('strong', '', name), el('small', '', actions));
    row.title = new URL(origin).hostname;
    const termsContent = siteTerms(network, origin);
    if (termsContent) {
      const terms = el('p', 'social-start-terms');
      terms.append(termsContent);
      terms.hidden = !input.checked;
      sites.append(terms);
      input.addEventListener('change', () => {
        terms.hidden = !input.checked;
      });
    }
    row.append(input, wording);
    picks.set(network, input);
    grid.append(row);
  });
  const notice = el('p', 'social-start-error');
  notice.setAttribute('role', 'alert');
  const footer = el('div', 'social-start-footer');
  const later = button(uiText('あとで', 'Not now'), 'button secondary small', () => void finish(false));
  later.id = 'social-start-later';
  const apply = button(
    uiText('選択を反映', 'Apply selection'),
    'button primary small',
    () => void finish(true),
  );
  apply.id = 'social-start-apply';
  footer.append(
    el(
      'span',
      '',
      hasPanel
        ? uiText(
            'これらの項目は後から設定で変更できます。',
            'You can change these options later in Settings.',
          )
        : uiText(
            '後から「SNS連携」でサイトや操作を変更できます。',
            'You can change sites and actions later in Social sites.',
          ),
    ),
    later,
    apply,
  );
  panel.append(sites, notice, footer);
  foldInitialOptions(
    panel,
    history
      ? uiText('SNSとクイック検索を設定（Xはオン）', 'Set up social sites and quick search (X is on)')
      : uiText('SNSの保存を設定する（Xはオン）', 'Choose social sites to save from (X is on)'),
    later,
  );

  function hide() {
    api.storage.onChanged.removeListener(changed);
    panel.remove();
  }
  function changed(changes: Record<string, chrome.storage.StorageChange>, area: string) {
    if (area !== 'local') return;
    if (changes[socialStartKey] && changes[socialStartKey].newValue !== true) hide();
    if (history && changes[historyKey] && changes[historyKey].newValue !== 'offer') {
      history.closest('label')?.remove();
      history = undefined;
    }
  }
  async function applyPermissions(selected: SocialNetwork[]) {
    const includeHistory = history?.checked === true;
    try {
      await enableInitialSites(selected, { siteIcons: siteIcons?.checked, history: includeHistory });
    } catch (error) {
      if (!(error instanceof InitialPermissionsDenied) || !includeHistory) throw error;
      // 一括許可が取り消されたら、履歴を外して他の選択をそのまま再試行できる。
      if (history) history.checked = false;
      if (selected.length || siteIcons?.checked) throw error;
      return historyDenied();
    }
    if (includeHistory && history && !(await enableGrantedSuggestions(api, 'history')))
      return historyDenied();
    return '';
  }

  async function finish(save: boolean) {
    if (apply.disabled || !panel.isConnected) return;
    notice.textContent = '';
    const inputs = panel.querySelectorAll('input');
    for (const input of inputs) input.disabled = true;
    apply.disabled = later.disabled = true;
    let warning = '';
    try {
      if (save) {
        const selected: SocialNetwork[] = [];
        if (mode !== 'bookmarks')
          for (const [network, input] of picks) if (network !== 'x' && input.checked) selected.push(network);
        warning = await applyPermissions(selected);
        if ((mode === 'bookmarks' || picks.get('x')?.checked === false) && library.settings.captureEnabled)
          library.settings = await updateSettings({ captureEnabled: false });
        if (sidebar) await api.storage.local.set({ [filterKey]: { mode }, [pagePanelKey]: sidebar.checked });
      }
      if (history && (await api.storage.local.get(historyKey))[historyKey] === 'offer')
        await api.storage.local.set({ [historyKey]: false });
      await api.storage.local.remove(socialStartKey);
      hide();
      if (save) toast(warning || uiText('設定を保存しました', 'Settings saved'));
    } catch (error) {
      notice.textContent = userErrorMessage(
        error,
        uiText('操作に失敗しました。もう一度お試しください。', 'Something went wrong. Please try again.'),
      );
    } finally {
      for (const input of inputs) input.disabled = false;
      apply.disabled = later.disabled = false;
    }
  }

  api.storage.onChanged.addListener(changed);
  if (!(await pending())) return hide();
  main.querySelector('.topbar')?.after(panel);
}
