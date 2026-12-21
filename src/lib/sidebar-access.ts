import { companionId } from './launcher-protocol';

export const sidebarAccessKey = 'truefav:side-panel:allowed-extensions';

export function sidebarAccessIds(raw: unknown, ownId: string): string[] {
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(
      raw.filter(
        (id): id is string =>
          typeof id === 'string' && /^[a-p]{32}$/.test(id) && id !== ownId && id !== companionId,
      ),
    ),
  ];
}

// Chromeが付けた拡張IDと送信元を照合する。Webページ、コンテンツスクリプト、
// 埋め込みフレーム、通常タブからの依頼は不可。New Tabは別の専用経路を使う。
export function registerSidebarAccess(api: typeof chrome, open: (tab: chrome.tabs.Tab) => Promise<boolean>) {
  let opening: Promise<boolean> | undefined;
  async function openCurrent() {
    const [tab] = await api.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.active || tab.incognito || tab.discarded || tab.windowId < 0) return false;
    return open(tab);
  }
  async function request(id: string) {
    const data = await api.storage.local.get(sidebarAccessKey);
    if (!sidebarAccessIds(data[sidebarAccessKey], api.runtime.id).includes(id)) return false;
    // 同時に届いた依頼で全タブを何度も処理しない。
    return (opening ??= openCurrent().finally(() => {
      opening = undefined;
    }));
  }
  api.runtime.onMessageExternal.addListener((message, sender, reply) => {
    if (
      message !== 'truefav.sidebar.open' ||
      !sender.id ||
      sender.tab ||
      (sender.frameId != null && sender.frameId !== 0) ||
      (sender.documentLifecycle && sender.documentLifecycle !== 'active')
    )
      return false;
    const origin = 'chrome-extension://' + sender.id;
    if (!sender.url?.startsWith(origin + '/') || (sender.origin && sender.origin !== origin)) return false;
    // 呼び出し側はタブやURLを指定できない。閲覧情報や保存内容は返さない。
    request(sender.id).then(reply, () => reply(false));
    return true;
  });
}
