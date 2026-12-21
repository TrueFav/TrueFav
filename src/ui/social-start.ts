import { hasCaptureAdapter } from '../integrations/available';
import { getCaptureActions, updateSettings } from '../lib/client';
import { isManualOnlyUrl } from '../lib/domain-tags';
import { webext } from '../lib/extension';
import { uiText } from '../lib/i18n';
import type { SidePanelMode } from '../lib/side-panel';
import { captureOrigins, socialInfo, type CaptureService, type SocialNetwork } from '../lib/social';
import { enableInitialSites, listSocialSites, socialStartKey } from '../lib/social-sites';
import { userErrorMessage } from '../lib/user-error';
import { toast } from './dialogs';
import { button, el } from './elements';
import { isDemo, library, web } from './library-state';
import { actionKey, filterKey } from './side-panel-filters';
import './styles/social-start.css';

// 新規インストール直後の一覧にだけ表示。空の一覧や連携数だけで初回と判断しない。
export async function showSocialStart(main: HTMLElement) {
  if (web || isDemo || window !== window.top || library.loadFailed) return;
  const api = webext();
  if (!api?.storage?.local || !api.scripting?.registerContentScripts || !api.permissions?.request) return;
  const pending = async () => (await api.storage.local.get(socialStartKey))[socialStartKey] === true;
  if (!(await pending())) return;
  const services = (Object.keys(captureOrigins) as CaptureService[]).filter(
    (network) => hasCaptureAdapter(network) && !isManualOnlyUrl(captureOrigins[network]),
  );
  if (!services.length || (await listSocialSites()).length || !library.settings.captureEnabled) {
    await api.storage.local.remove(socialStartKey);
    return;
  }

  const panel = el('section', 'social-start');
  panel.setAttribute('aria-labelledby', 'social-start-title');
  panel.id = 'social-start';
  const hasPanel =
    typeof api.sidePanel?.open === 'function' &&
    api.runtime.getManifest().side_panel?.default_path === 'side-panel.html';
  const title = el(
    'h2',
    '',
    hasPanel
      ? uiText('TrueFavをどう使いますか？', 'How will you use TrueFav?')
      : uiText('よく使うSNSを選ぶ', 'Choose your social sites'),
  );
  title.id = 'social-start-title';
  panel.append(title);
  const sites = el('div', 'social-start-sites');
  const modes = new Map<SidePanelMode, HTMLInputElement>();
  let mode: SidePanelMode = 'social';
  if (hasPanel) {
    const choices = el('div', 'social-start-options social-start-modes');
    choices.setAttribute('role', 'radiogroup');
    choices.setAttribute('aria-labelledby', title.id);
    const option = (id: SidePanelMode, name: string, hint: string) => {
      const row = el('label');
      const input = el('input');
      input.type = 'radio';
      input.name = 'first-use';
      input.value = id;
      input.checked = id === mode;
      input.addEventListener('change', () => {
        if (!input.checked) return;
        mode = id;
        sites.hidden = id === 'bookmarks';
        notice.textContent = '';
      });
      const wording = el('span');
      wording.append(el('strong', '', name), el('small', '', hint));
      row.append(input, wording);
      modes.set(id, input);
      choices.append(row);
    };
    option(
      'bookmarks',
      uiText('ブックマーク中心', 'Bookmarks first'),
      uiText(
        'アイコンでブックマークのサイドパネルを開きます。Xを含むSNSの自動保存はオフです。',
        'The icon opens bookmarks in the side panel. Automatic saving is off for all social sites, including X.',
      ),
    );
    option(
      'social',
      uiText('SNS中心', 'Social posts first'),
      uiText(
        'アイコンで一覧を開きます。サイドパネルにはSNSの投稿を表示します。',
        'The icon opens your library. The side panel shows social posts.',
      ),
    );
    option(
      'all',
      uiText('両方使う', 'Use both'),
      uiText(
        'アイコンでサイドパネルを開き、ブックマークとSNSの投稿をまとめて表示します。',
        'The icon opens the side panel with bookmarks and social posts together.',
      ),
    );
    panel.append(choices);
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
  const terms = el('p', 'social-start-terms');
  const link = el('a', '', uiText('Misskey.ioの利用規約', 'Misskey.io terms'));
  link.href = 'https://support.misskey.io/ja/articles/14193143-%E5%88%A9%E7%94%A8%E8%A6%8F%E7%B4%84';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  terms.hidden = true;
  terms.append(
    link,
    uiText(
      'では、個人利用の範囲を超えるデータ収集を禁止し、年間500件以上の収集には事前連絡を求めています。',
      ' prohibit collecting data beyond personal use and require advance contact for 500 or more items per year.',
    ),
  );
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
    const name =
      network === 'misskey' || network === 'mastodon' ? new URL(captureOrigins[network]).hostname : info.name;
    const actions = triggers[i].map((key) => info.labels[key]).join(' / ');
    wording.append(el('strong', '', name), el('small', '', actions));
    row.title = new URL(captureOrigins[network]).hostname;
    if (network === 'misskey')
      input.addEventListener('change', () => {
        terms.hidden = !input.checked;
      });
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
            '後から設定でサイドパネルとSNS連携を変更できます。',
            'You can change the side panel and social sites later in Settings.',
          )
        : uiText(
            '後から「SNS連携」でサイトや操作を変更できます。',
            'You can change sites and actions later in Social sites.',
          ),
    ),
    later,
    apply,
  );
  sites.append(prompt, grid, terms);
  panel.append(sites, notice, footer);

  function hide() {
    api.storage.onChanged.removeListener(changed);
    panel.remove();
  }
  function changed(changes: Record<string, chrome.storage.StorageChange>, area: string) {
    if (area === 'local' && changes[socialStartKey] && changes[socialStartKey].newValue !== true) hide();
  }
  async function finish(save: boolean) {
    if (apply.disabled || !panel.isConnected) return;
    notice.textContent = '';
    for (const input of [...picks.values(), ...modes.values()]) input.disabled = true;
    apply.disabled = later.disabled = true;
    try {
      if (save) {
        const selected: SocialNetwork[] = [];
        if (mode !== 'bookmarks')
          for (const [network, input] of picks) if (network !== 'x' && input.checked) selected.push(network);
        // 選択前には権限要求・ページ取得をしない。拒否時はXを含めて設定を変えない。
        await enableInitialSites(selected);
        if ((mode === 'bookmarks' || picks.get('x')?.checked === false) && library.settings.captureEnabled)
          library.settings = await updateSettings({ captureEnabled: false });
        if (hasPanel) await api.storage.local.set({ [filterKey]: { mode }, [actionKey]: mode !== 'social' });
      }
      await api.storage.local.remove(socialStartKey);
      hide();
      if (save) toast(uiText('設定を保存しました', 'Settings saved'));
    } catch (error) {
      notice.textContent = userErrorMessage(
        error,
        uiText('操作に失敗しました。もう一度お試しください。', 'Something went wrong. Please try again.'),
      );
    } finally {
      for (const input of [...picks.values(), ...modes.values()]) input.disabled = false;
      apply.disabled = later.disabled = false;
    }
  }

  api.storage.onChanged.addListener(changed);
  if (!(await pending())) return hide();
  main.querySelector('.topbar')?.after(panel);
}
