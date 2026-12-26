import { uiText } from '../lib/i18n';
import { toast } from './dialogs';
import { button, el } from './elements';
import { foldInitialOptions } from './first-use';

// ブックマークの同期やバックアップでは、別の端末の外部通信を有効にしない。
export function webIconPreferences(key: string, description?: () => string) {
  function choice() {
    try {
      return localStorage.getItem(key);
    } catch {
      return 'off';
    }
  }

  let update: ((enabled: boolean) => void) | undefined;
  function watchWebIcons(listener: (enabled: boolean) => void) {
    update = listener;
    listener(choice() === 'on');
    window.addEventListener('storage', (event) => {
      if (event.key === key || event.key === null) refresh();
    });
  }

  function refresh() {
    const enabled = choice() === 'on';
    document.getElementById('web-site-icons-start')?.remove();
    const control = document.querySelector<HTMLInputElement>('input[name="' + key + '"]');
    if (control) control.checked = enabled;
    update?.(enabled);
  }

  function save(enabled: boolean) {
    try {
      localStorage.setItem(key, enabled ? 'on' : 'off');
    } catch {
      toast(uiText('設定を保存できませんでした。', 'Could not save settings.'), true);
      refresh();
      return;
    }
    refresh();
    toast(uiText('設定を保存しました', 'Settings saved'));
  }

  function iconChoice(initial: boolean) {
    const row = el('label', 'setting-row');
    const input = el('input', initial ? '' : 'switch');
    input.type = 'checkbox';
    const title = uiText('サイトのアイコンを表示', 'Show site icons');
    input.setAttribute('aria-label', title);
    const detail = el(
      'small',
      '',
      description?.() ??
        uiText(
          '画面に表示されたカードのアイコンを取得します。保存先のサイトや転送先にはIPアドレスと接続時刻が伝わります。保存したページのパスや検索語は送りません。',
          'TrueFav loads icons for visible cards. Saved sites and any sites they redirect to can see your IP address and the request time. Page paths and search terms are not sent.',
        ),
    );
    detail.id = initial ? 'web-icons-intro' : 'web-icons-detail';
    input.setAttribute('aria-describedby', detail.id);
    const caption = el('span');
    caption.append(el('strong', '', title), detail);
    if (initial) {
      input.checked = true;
      row.append(input, caption);
    } else {
      row.dataset.setting = 'siteIcons';
      input.name = key;
      input.checked = choice() === 'on';
      input.onchange = () => save(input.checked);
      row.append(caption, input);
    }
    return { row, input };
  }

  function webIconSetting() {
    return iconChoice(false).row;
  }

  function offerWebIcons(main: HTMLElement, compact = false) {
    if (choice() !== null) return;
    const panel = el('section', 'social-start web-icons-start');
    panel.id = 'web-site-icons-start';
    const { row, input } = iconChoice(true);
    const footer = el('div', 'social-start-footer');
    const later = button(uiText('あとで', 'Not now'), 'button secondary small', () => save(false));
    const apply = button(uiText('選択を反映', 'Apply selection'), 'button primary small', () =>
      save(input.checked),
    );
    later.id = 'web-site-icons-later';
    apply.id = 'web-site-icons-apply';
    footer.append(
      el(
        'span',
        '',
        uiText(
          '「選択を反映」まで取得しません。後から「詳細設定」で変更できます。',
          'No icons are requested until you apply your selection. You can change this later in Advanced settings.',
        ),
      ),
      later,
      apply,
    );
    panel.append(row, footer);
    if (compact) foldInitialOptions(panel, uiText('サイトのアイコンを表示', 'Show site icons'), later);
    main.querySelector('.topbar')?.after(panel);
  }

  return { watch: watchWebIcons, setting: webIconSetting, offer: offerWebIcons };
}
const browser = webIconPreferences('truefav-web-site-icons');
export const watchWebIcons = browser.watch;
export const webIconSetting = browser.setting;
export const offerWebIcons = browser.offer;
