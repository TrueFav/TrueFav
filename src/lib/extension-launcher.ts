import { detectLibrary, manageUrl, officialSite, openLibrary, storeId } from './launcher-protocol';

const panelAction = 'truefav:side-panel:action';
const panelPath = 'side-panel.html';

// 開く操作にはユーザーのクリックが必要。SW休止直後もChromeのコールバックを1回だけ
// 経由して設定を読み、Promiseの完了待ちや別のAPI呼び出しを挟まずにopenを呼ぶ。
function trySidePanel(api: typeof chrome, windowId: number) {
  return new Promise<boolean>((resolve) => {
    api.storage.local.get(panelAction, async (settings) => {
      if (api.runtime.lastError || settings?.[panelAction] !== true) return resolve(false);
      try {
        await api.sidePanel.open({ windowId });
        resolve(true);
      } catch {
        resolve(false);
      }
    });
  }).catch(() => false);
}

// ツールバー、サイドパネル、公式Web版から同じ一覧を再利用する。URLやカードは受け取らない。
export function registerLibraryLauncher(api: typeof chrome) {
  const { runtime, tabs, windows } = api;
  const hasContexts = typeof runtime.getContexts === 'function';
  let opening: Promise<number | undefined> | undefined;

  async function findLibrary(url: string, windowId?: number) {
    let candidates: chrome.tabs.Tab[] = [];
    // ストア版では閲覧中のページを調べず、自分の一覧タブだけを探す。
    if (hasContexts) {
      const contexts = await runtime.getContexts({
        contextTypes: ['TAB'],
        frameIds: [0],
        documentUrls: [url],
        incognito: false,
      });
      // Chromeでは休止中にもコンテキストが残る場合がある。閉じたタブや移動中の別ページは除く。
      const current = await Promise.all(contexts.map(({ tabId }) => tabs.get(tabId).catch(() => undefined)));
      candidates = current.filter(
        (tab): tab is chrome.tabs.Tab =>
          !!tab &&
          !tab.incognito &&
          (!tab.url || tab.url === url) &&
          (!tab.pendingUrl || tab.pendingUrl === url),
      );
    }
    // コンテキストのない休止タブは、URLを確認できる場合だけ再利用する。
    if (!candidates.length) {
      const others = await tabs.query(hasContexts ? { discarded: true } : {});
      candidates = others.filter((tab) => tab.url === url && !tab.incognito && !tab.pendingUrl);
    }
    // 入力が残る稼働中の一覧を優先し、同じ状態なら起動元のウィンドウから選ぶ。
    const rank = (tab: chrome.tabs.Tab) =>
      (tab.discarded ? 4 : 0) + (tab.windowId === windowId ? 0 : 2) + (tab.active ? 0 : 1);
    return candidates.sort((a, b) => rank(a) - rank(b))[0];
  }

  async function showLibrary(windowId?: number) {
    const url = runtime.getURL('index.html');
    for (let attempt = 0; attempt < 2; attempt++) {
      const tab = await findLibrary(url, windowId);
      if (tab?.id == null) break;
      // 入力やスクロール位置を保つため、既存タブを再読込しない。
      try {
        const active = await tabs.update(tab.id, { active: true });
        await windows.update(active?.windowId ?? tab.windowId, { focused: true });
        return tab.id;
      } catch (error) {
        // 選択の直前に閉じられた場合だけ再検索。フォーカス失敗で一覧を増やさない。
        if (attempt || (await tabs.get(tab.id).catch(() => undefined))) throw error;
      }
    }
    const created = await tabs.create(windowId == null ? { url } : { url, windowId });
    // タブ作成直後に別の起動要求が届いても、一覧の認識まで同じ処理を待たせる。
    if (hasContexts && created?.id != null) {
      for (let i = 0; i < 40; i++) {
        const [page] = await runtime.getContexts({
          tabIds: [created.id],
          frameIds: [0],
          documentUrls: [url],
        });
        if (page) return created.id;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error('Library did not open');
    }
    return created?.id;
  }

  const launch = (source?: chrome.tabs.Tab) =>
    (opening ??= showLibrary(source?.incognito ? undefined : source?.windowId).finally(() => {
      opening = undefined;
    }));
  function replyToLaunch(source: chrome.tabs.Tab | undefined, reply: (ok: boolean) => void) {
    launch(source).then(
      () => reply(true),
      () => reply(false),
    );
    return true;
  }

  if (
    typeof api.sidePanel?.open === 'function' &&
    runtime.getManifest().side_panel?.default_path === panelPath
  ) {
    // Chromeの自動開閉ではactiveTabが付与されないため、通常のアイコンクリックを受ける。
    const native = typeof chrome !== 'undefined' && chrome.runtime?.id === runtime.id ? chrome : api;
    api.action.onClicked.addListener(async (tab) => {
      if (!tab?.incognito && tab?.windowId >= 0 && (await trySidePanel(native, tab.windowId))) return;
      return launch(tab);
    });
    runtime.onMessage.addListener((message, sender, reply) => {
      if (
        message !== 'truefav:side-panel:open-library' ||
        sender.id !== runtime.id ||
        sender.url !== runtime.getURL(panelPath) ||
        // Chromeのパネルには送信元タブがなく、frameIdも付かない場合がある。
        (sender.frameId !== 0 && (sender.tab || sender.frameId !== undefined)) ||
        sender.tab?.incognito
      )
        return false;
      return replyToLaunch(sender.tab, reply);
    });
  } else api.action.onClicked.addListener(launch);

  if (runtime.id !== storeId) return launch;
  runtime.onMessageExternal.addListener((message, sender, reply) => {
    // Chromeが付けた送信元情報を検査。設定からの選び直しだけは、履歴を置き換えた後も
    // 元の固定URLが渡る場合がある。埋め込みや、認証・共有用のURLからは操作させない。
    if (
      sender.id !== undefined ||
      sender.origin !== officialSite ||
      (sender.url !== officialSite + '/' &&
        sender.url !== officialSite + '/index.html' &&
        sender.url !== manageUrl) ||
      sender.frameId !== 0 ||
      sender.documentLifecycle !== 'active' ||
      !sender.tab?.active ||
      sender.tab.incognito !== false
    )
      return false;
    if (message === detectLibrary) {
      reply(true);
      return false;
    }
    if (message !== openLibrary) return false;
    return replyToLaunch(sender.tab, reply);
  });
  return launch;
}
