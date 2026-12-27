import { uiText } from './i18n';
import { historyKey, openTabsKey } from './quick-search';

type Source = 'history' | 'tabs';
const keys = { history: historyKey, tabs: openTabsKey };

// 未許可の Chrome では history API 自体が見えない。配布時の宣言と許可操作の有無で判断する。
export function offersHistory(api: typeof chrome) {
  return (
    api.runtime.getManifest().optional_permissions?.includes('history') === true &&
    typeof api.permissions?.request === 'function' &&
    typeof api.permissions?.remove === 'function' &&
    typeof api.permissions?.contains === 'function'
  );
}

export const historyOption = () =>
  uiText('Chromeの閲覧履歴を候補に表示', 'Suggest pages from Chrome history');

export const historyDescription = () =>
  uiText(
    'クイック検索で、入力前に最近見たページを最大5件、入力後に一致するページを表示します。「新しいタブに検索候補を表示」がオンなら、TrueFav New Tab 1.2.1以降にも候補のタイトルとURLを渡します。履歴は端末内でのみ参照し、保存・変更しません。',
    'Quick search shows up to five recent pages before you type, then matching pages. If “Show search suggestions on new tabs” is on, TrueFav New Tab 1.2.1 or later also receives their titles and URLs. TrueFav reads history only on this device and never saves or changes it.',
  );

export const historyDenied = () =>
  uiText(
    '閲覧履歴へのアクセスが許可されなかったため、履歴の候補はオフです。',
    'History suggestions are off because access to browsing history was denied.',
  );

// 初回の一括許可と設定画面の個別許可は、どちらも許可と端末設定がそろった場合だけ有効にする。
export async function enableGrantedSuggestions(api: typeof chrome, source: Source) {
  const permission = { permissions: [source] };
  try {
    if (!(await api.permissions.contains(permission))) return false;
    await api.storage.local.set({ [keys[source]]: true });
    return true;
  } catch (error) {
    await api.permissions.remove(permission);
    throw error;
  }
}

export async function setSearchPermission(api: typeof chrome, source: Source, enabled: boolean) {
  const permission = { permissions: [source] };
  if (enabled) {
    // Chromeの許可画面を出せるよう、クリックからほかの非同期処理を挟まない。
    if ((await api.permissions.request(permission)) && (await enableGrantedSuggestions(api, source)))
      return '';
    return source === 'history'
      ? historyDenied()
      : uiText(
          'タブへのアクセスが許可されていないため、開いているタブは候補に表示しません。',
          'Open tab suggestions stay off without access to tabs.',
        );
  }

  // 設定の保存と権限の解除のうち、一方が失敗してももう一方で機能を止める。
  try {
    await api.storage.local.set({ [keys[source]]: false });
  } finally {
    await api.permissions.remove(permission);
  }
  if (!(await api.permissions.contains(permission))) return '';
  return source === 'history'
    ? uiText(
        '履歴の候補はオフですが、Chromeの閲覧履歴へのアクセス権限が残っています。',
        'History suggestions are off, but Chrome still allows access to browsing history.',
      )
    : uiText(
        'タブの候補表示はオフですが、Chromeのタブへのアクセス権限が残っています。',
        'Open tab suggestions are off, but Chrome still allows access to tabs.',
      );
}
