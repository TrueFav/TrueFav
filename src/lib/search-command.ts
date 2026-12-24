import { hasPagePanel, panelSender } from './page-panel';
import { uiText } from './i18n';
import { detailVisit, isDetailVisit, visitLibrary } from './library-visit';
import { searchIntent, webSearchEnabled, webSearchKey, type SearchAction } from './quick-search';
import { recentLinks, searchSuggestions } from './quick-search-results';
import { activateTab, matchingTabs } from './open-tabs';
import { newTabSuggestionsKey, openTabLabel, openTabsKey, type SearchLink } from './quick-search';
import { registerSearchWindow } from './search-window';
import { recordSearchChoice } from './repository';
import { safeUrl } from './validation';

type Launch = (source?: chrome.tabs.Tab) => Promise<number | undefined>;
type Where = 'currentTab' | 'newForegroundTab' | 'newBackgroundTab' | 'fromPopup';

async function navigate(api: typeof chrome, tab: chrome.tabs.Tab, url: string, where: Where) {
  if (where === 'currentTab' && tab.id != null) await api.tabs.update(tab.id, { url });
  else await api.tabs.create({ url, active: where !== 'newBackgroundTab', windowId: tab.windowId });
  return true;
}

// 画面を開いた後で設定や権限が変わった場合も、Web検索へ暗黙に切り替えない。
export async function runSearch(
  api: typeof chrome,
  launch: Launch,
  tab: chrome.tabs.Tab,
  text: unknown,
  action: SearchAction,
  where: Where = 'newForegroundTab',
) {
  if (
    !tab.active ||
    tab.incognito ||
    tab.id == null ||
    typeof text !== 'string' ||
    !text.trim() ||
    text.length > 8192
  )
    return false;
  if (action === 'lookup')
    return (await visitLibrary(await launch(tab), { kind: 'lookup', text: text.trim() })) === 'opened';
  const intent = searchIntent(text);
  if (intent.kind !== action || !(await webSearchEnabled(api))) return false;
  if (intent.kind === 'url') return navigate(api, tab, intent.url, where);
  if (intent.kind !== 'web' || !api.search?.query) return false;
  if (where === 'currentTab') await api.search.query({ text: intent.text, tabId: tab.id });
  else if (where === 'newBackgroundTab' || where === 'fromPopup') {
    const target = await api.tabs.create({
      active: where === 'fromPopup',
      url: 'about:blank',
      windowId: tab.windowId,
    });
    if (target.id == null) return false;
    await api.search.query({ text: intent.text, tabId: target.id });
  } else await api.search.query({ text: intent.text, disposition: 'NEW_TAB' });
  return true;
}

function markup(text: string) {
  return text
    .replace(/[\u0000-\u001f]/g, ' ')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function registerOmnibox(api: typeof chrome, launch: Launch) {
  const box = api.omnibox;
  if (!box) return;
  let seq = 0;
  const offered = new Map<string, SearchLink>();
  let shown: { text: string; action: SearchAction } | undefined;
  const setHint = (description: string) => box.setDefaultSuggestion({ description: markup(description) });
  function reset() {
    seq++;
    shown = undefined;
    offered.clear();
    setHint(uiText('TrueFavの一覧で検索', 'Search in TrueFav'));
  }
  box.onInputStarted.addListener(reset);
  box.onInputCancelled.addListener(reset);
  box.onInputChanged.addListener((text, suggest) => {
    reset();
    const current = seq;
    const intent = searchIntent(text);
    void webSearchEnabled(api).then((enabled) => {
      if (!enabled || current !== seq || (intent.kind !== 'web' && intent.kind !== 'url')) return;
      shown = { text, action: intent.kind };
      setHint(
        intent.kind === 'url' ? uiText('URLを開く', 'Open URL') : uiText('Webで検索', 'Search the web'),
      );
    });
    void searchSuggestions(api, text)
      .then((links) => {
        if (current !== seq) return;
        const rows: chrome.omnibox.SuggestResult[] = [];
        for (const link of links) {
          if (offered.has(link.url) || link.url === text || !/^https?:\/\//i.test(link.url)) continue;
          offered.set(link.url, link);
          const prefix = link.tabId != null ? markup(openTabLabel()) + ' · ' : '';
          rows.push({
            content: link.url,
            description:
              prefix + markup(link.title) + ' <url>' + markup(new URL(link.url).hostname) + '</url>',
          });
        }
        suggest(rows);
      })
      .catch(() => {
        if (current === seq) suggest([]);
      });
  });
  box.onInputEntered.addListener((text, where) => {
    const picked = offered.get(text);
    const action = shown?.text === text ? shown.action : 'lookup';
    reset();
    void api.tabs
      .query({ active: true, lastFocusedWindow: true })
      .then(async ([tab]) => {
        if (!tab?.active || tab.incognito || !text.trim()) return;
        if (picked?.tabId != null) return activateTab(api, tab, picked.tabId, picked.url);
        if (picked) {
          await navigate(api, tab, text, where);
          await recordSearchChoice(picked.url).catch(() => {});
          return true;
        }
        return runSearch(api, launch, tab, text, action, where);
      })
      .catch(() => {});
  });
}

// 旧版の未設定は「端末内のみ」の選択として維持する。起動や設定の読み取り時には補完しない。
export async function initializeSearchSettings(
  api: typeof chrome,
  details: { reason: string; previousVersion?: string },
) {
  if (details?.reason !== 'install' || details.previousVersion || !hasPagePanel(api)) return;
  // 読み込み直しなどで既存の保存領域がある場合や、確認できない場合も初期値で上書きしない。
  if ((await api.storage.local.getBytesInUse(null)) !== 0) return;
  await api.storage.local.set({ [webSearchKey]: true, [newTabSuggestionsKey]: true });
}

export function registerSearch(api: typeof chrome, launch: Launch) {
  if (!hasPagePanel(api)) return;
  registerSearchWindow(api);
  registerOmnibox(api, launch);
  api.permissions.onRemoved.addListener((change) => {
    if (change.permissions?.includes('tabs'))
      void api.storage.local.set({ [openTabsKey]: false }).catch(() => {});
    if (change.permissions?.includes('search'))
      void api.storage.local.set({ [webSearchKey]: false }).catch(() => {});
  });
  api.runtime.onMessage.addListener((message, sender, reply) => {
    const tab = sender.tab;
    if (
      !tab?.active ||
      tab.incognito ||
      sender.id !== api.runtime.id ||
      !(
        panelSender(api, sender) ||
        (sender.url === api.runtime.getURL('quick-search.html') && sender.frameId === 0)
      )
    )
      return false;
    if (message?.type === 'truefav:quick-search:switch') {
      activateTab(api, tab, message.tabId, message.url).then(reply, () => reply(false));
      return true;
    }
    if (message?.type === 'truefav:quick-search:tabs' && typeof message.text === 'string') {
      matchingTabs(api, message.text, tab).then(reply, () => reply([]));
      return true;
    }
    if (message?.type === 'truefav:quick-search:chosen') {
      recordSearchChoice(message.url).then(
        () => reply(true),
        () => reply(false),
      );
      return true;
    }
    if (
      message?.type === 'truefav:quick-search:run' ||
      message?.type === 'truefav:quick-search:open' ||
      message?.type === 'truefav:quick-search:detail'
    ) {
      // 小窓の中に結果タブを作ると閉じたときに失われる。通常のウィンドウへ戻す。
      const popup = sender.frameId === 0;
      const target = popup
        ? api.windows.getLastFocused({ windowTypes: ['normal'] }).then(async (parent) => {
            if (!parent.id || parent.incognito) return;
            const [source] = await api.tabs.query({ active: true, windowId: parent.id });
            return source;
          })
        : Promise.resolve(tab);
      target
        .then(async (source) => {
          if (!source?.active || source.incognito) return false;
          if (message.type === 'truefav:quick-search:detail') {
            if (!isDetailVisit(message.detail)) return false;
            return (await visitLibrary(await launch(source), detailVisit(message.detail))) === 'opened';
          }
          if (message.type === 'truefav:quick-search:open') {
            // 新しいタブが開くと検索窓は消えるので、本体側で選択の記録まで完了する。
            const url = safeUrl(message.url);
            if (!url) return false;
            await navigate(api, source, url, 'newForegroundTab');
            // 追加プロファイルから開いたURLをメインの候補順位に記録しない。
            if (!message.privateSearch) await recordSearchChoice(url).catch(() => {});
            return true;
          }
          return runSearch(
            api,
            launch,
            source,
            message.text,
            message.action,
            popup ? 'fromPopup' : 'newForegroundTab',
          );
        })
        .then(reply, () => reply(false));
      return true;
    }
    if (message?.type === 'truefav:quick-search:suggest' && typeof message.text === 'string') {
      const rows =
        message.text === '' && message.recent === true
          ? recentLinks(api, tab)
          : searchSuggestions(api, message.text, tab, true);
      rows.then(reply, () => reply([]));
      return true;
    }
    return false;
  });
}
