export const pagePanelKey = 'truefav:side-panel:page';
export const pagePanelAutoKey = 'truefav:side-panel:auto';
// 権限や自動起動の設定は変えず、閉じている間は新しいページでも表示しない。
export const pagePanelClosedKey = 'truefav:side-panel:closed';
export const pagePanelHideKey = 'truefav:side-panel:hide-seconds';
export const pagePanelWidthKey = 'truefav:side-panel:width';

// 手動で開く場合も、登録スクリプトで開く場合も、同じキーと範囲を渡す。
export const pageRailOptions = {
  modeKey: pagePanelKey,
  autoKey: pagePanelAutoKey,
  closedKey: pagePanelClosedKey,
  hideKey: pagePanelHideKey,
  widthKey: pagePanelWidthKey,
  minWidth: 112,
  maxWidth: 400,
  defaultWidth: 180,
  maxSeconds: 300,
};

export function normalizePagePanelHide(value: unknown): number {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= pageRailOptions.maxSeconds
    ? value
    : 0;
}

export function hasPagePanel(api: typeof chrome) {
  const resources = api?.runtime?.getManifest?.().web_accessible_resources;
  return !!resources?.some(
    (entry) => typeof entry !== 'string' && entry.resources.includes('page-panel.html'),
  );
}

export function panelSender(api: typeof chrome, sender: chrome.runtime.MessageSender) {
  return (
    sender.id === api.runtime.id &&
    sender.url === 'chrome-extension://' + api.runtime.id + '/page-panel.html' &&
    !!sender.documentId &&
    sender.documentLifecycle === 'active' &&
    (sender.frameId ?? 0) > 0 &&
    !!sender.tab?.active &&
    sender.tab.id != null &&
    !sender.tab.incognito
  );
}

// 閲覧ページのスクリプトは拡張の内部メッセージを送れない。
// 同じタブの分離環境と、その環境が直接指定した子フレームだけを組にする。
export function registerPagePanel(api: typeof chrome) {
  const pending = new Map<number, string>();
  // 画面分割など、非アクティブでも document.hidden が変わらないタブだけ復帰を知らせる。
  const suspended = new Set<number>();
  api.tabs.onActivated.addListener(({ tabId }) => {
    if (suspended.delete(tabId)) {
      void api.tabs.sendMessage(tabId, 'truefav:page-panel:resume', { frameId: 0 }).catch(() => {});
    }
  });
  api.tabs.onRemoved.addListener((id) => suspended.delete(id));
  api.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[pagePanelClosedKey]?.newValue === true) {
      pending.clear();
      suspended.clear();
    }
  });
  api.runtime.onMessage.addListener((message, sender, reply) => {
    const tab = sender.tab;
    if (!tab || tab.incognito || tab.id == null || sender.id !== api.runtime.id) return false;
    const id = tab.id;
    if (message === 'truefav:page-panel:request' || message === 'truefav:page-panel:paused') {
      if (sender.frameId !== 0 || !/^https?:\/\//.test(sender.url ?? '')) return false;
      if (!tab.active) {
        suspended.add(id);
        reply('suspend');
        return false;
      }
      suspended.delete(id);
      if (message === 'truefav:page-panel:paused') {
        reply('resume');
        return false;
      }
      api.storage.local.get([pagePanelKey, pagePanelClosedKey]).then(
        (data) => {
          if (data[pagePanelKey] === false) return reply(false);
          if (data[pagePanelClosedKey] === true) return reply('closed');
          const ticket = crypto.randomUUID();
          pending.set(id, ticket);
          setTimeout(() => {
            if (pending.get(id) === ticket) pending.delete(id);
          }, 10000);
          reply(ticket);
        },
        () => reply(false),
      );
      return true;
    }
    if (message?.type !== 'truefav:page-panel:claim' || !panelSender(api, sender)) return false;
    const ticket = pending.get(id);
    if (!ticket || ticket !== message.ticket) {
      reply(false);
      return false;
    }
    pending.delete(id);
    reply(true);
    return false;
  });
}
