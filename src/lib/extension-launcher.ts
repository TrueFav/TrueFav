import { detectLibrary, manageUrl, officialSite, openLibrary, storeId } from './launcher-protocol';

// 拡張の一覧を開く入口はツールバーと公式Web版で共通。Web版からURLやカードは受け取らない。
export function registerLibraryLauncher(api: typeof chrome) {
  const { runtime, tabs, windows } = api;
  const hasContexts = typeof runtime.getContexts === 'function';
  let opening: Promise<void> | undefined;

  async function findLibrary(url: string) {
    // ストア版では閲覧中のページを調べず、自分の一覧タブだけを探す。
    if (hasContexts) {
      const [context] = await runtime.getContexts({
        contextTypes: ['TAB'],
        frameIds: [0],
        documentUrls: [url],
        incognito: false,
      });
      if (context) return { id: context.tabId, windowId: context.windowId };
    }
    // 休止中は実行中のコンテキストがない。URLを確認できる場合だけ再利用する。
    const candidates = await tabs.query(hasContexts ? { discarded: true } : {});
    return candidates.find((tab) => tab.url === url && !tab.incognito);
  }

  async function showLibrary() {
    const url = runtime.getURL('index.html');
    const tab = await findLibrary(url);
    if (tab?.id != null) {
      // 入力やスクロール位置を保つため、既存タブを再読込しない。
      await tabs.update(tab.id, { active: true });
      if (tab.windowId != null) await windows.update(tab.windowId, { focused: true });
      return;
    }
    const created = await tabs.create({ url });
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

  const launch = () =>
    (opening ??= showLibrary().finally(() => {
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
    launch().then(
      () => reply(true),
      () => reply(false),
    );
    return true;
  });
}
