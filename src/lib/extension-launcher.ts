import { detectLibrary, manageUrl, officialSite, openLibrary, storeId } from './launcher-protocol';

// 拡張の一覧を開く入口はツールバーと公式Web版で共通。Web版からURLやカードは受け取らない。
export function registerLibraryLauncher(api: typeof chrome) {
  const { runtime, tabs, windows } = api;
  const hasContexts = typeof runtime.getContexts === 'function';
  let opening: Promise<void> | undefined;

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
        return;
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
        if (page) return;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error('Library did not open');
    }
  }

  const launch = (source?: chrome.tabs.Tab) =>
    (opening ??= showLibrary(source?.incognito ? undefined : source?.windowId).finally(() => {
      opening = undefined;
    }));
  api.action.onClicked.addListener(launch);

  if (runtime.id !== storeId) return;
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
    launch(sender.tab).then(
      () => reply(true),
      () => reply(false),
    );
    return true;
  });
}
