import { uiText } from '../lib/i18n';
import { el } from './elements';

// 一覧とサイドバーに共通の設定。Chromeの許可状態だけを使い、別の保存値は持たない。
export function chromeIconSetting(container: HTMLElement, api: typeof chrome) {
  const access: chrome.permissions.Permissions = { permissions: ['favicon'] };
  const row = el('label', 'setting-row');
  row.dataset.setting = 'siteIcons';
  const title = uiText('サイトのアイコンを表示', 'Show site icons');
  const detail = el(
    'small',
    '',
    uiText(
      '一覧とサイドバーで、この端末のChromeにあるアイコンを使います。TrueFavはアイコンを外部に取りに行かず、保存もしません。',
      'The library and sidebar use icons from Chrome on this device. TrueFav does not contact external sites for icons or store them.',
    ),
  );
  detail.id = 'chrome-icons-detail';
  const status = el('small');
  status.setAttribute('role', 'status');
  const caption = el('span');
  caption.append(el('strong', '', title), detail, status);
  const input = el('input', 'switch');
  input.type = 'checkbox';
  input.name = 'truefav:site-icons';
  input.setAttribute('aria-label', title);
  input.setAttribute('aria-describedby', detail.id);
  input.disabled = true;
  row.append(caption, input);
  container.append(row);

  // Chrome側の許可変更と設定画面からの操作が重なっても、最後の確認結果だけを使う。
  let revision = 0;
  async function refresh(requested?: boolean) {
    const current = ++revision;
    try {
      const granted = await api.permissions.contains(access);
      if (current !== revision) return;
      input.checked = granted;
      input.indeterminate = false;
      status.textContent =
        requested === undefined || granted === requested
          ? ''
          : requested
            ? uiText('サイトのアイコンの表示はオフのままです。', 'Site icons remain off.')
            : uiText(
                'アイコンの許可を取り消せませんでした。もう一度お試しください。',
                'Couldn’t revoke icon access. Try again.',
              );
    } catch {
      if (current !== revision) return;
      input.indeterminate = true;
      status.textContent = uiText(
        'アイコンの許可を確認できません。設定を開き直してください。',
        'Couldn’t check icon access. Reopen settings.',
      );
    }
  }
  input.onchange = async () => {
    const enabled = input.checked;
    const focused = document.activeElement === input;
    input.disabled = true;
    status.textContent = '';
    try {
      if (enabled) await api.permissions.request(access);
      else await api.permissions.remove(access);
    } catch {
      // 拒否や権限変更の失敗も、直後に実際の状態を確認して案内する。
    }
    await refresh(enabled);
    input.disabled = false;
    if (focused && document.activeElement === document.body) input.focus({ preventScroll: true });
  };
  const changed = (permissions: chrome.permissions.Permissions) => {
    if (permissions.permissions?.includes('favicon')) void refresh();
  };
  api.permissions.onRemoved.addListener(changed);
  api.permissions.onAdded.addListener(changed);
  void refresh().then(() => {
    input.disabled = false;
  });
  return () => {
    api.permissions.onRemoved.removeListener(changed);
    api.permissions.onAdded.removeListener(changed);
  };
}
