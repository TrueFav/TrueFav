import { newTabSuggestionsKey, webSearchEnabled, webSearchKey, searchFilterKey } from './quick-search';
import { quickLinks, recentLinks, searchSuggestions } from './quick-search-results';
import { activateTab } from './open-tabs';
import { openTabsKey } from './quick-search';
import { runSearch } from './search-command';
import { companionId } from './launcher-protocol';
import { hasPagePanel } from './page-panel';
import { newTabKey, newTabUnifiedKey } from './side-panel';
import { onPinsChanged } from './pins';
import { recordSearchChoice, subscribe } from './repository';
import { rankingKey } from './search-ranking';
import { newTabPins, pinnedNoteId, showNewTabPins } from './new-tab-pins';
import { visitLibrary } from './library-visit';
import { allowedHomeSection, newTabHome } from './new-tab-home';
import { homeKeys, searchOnlyKey, selectedHomeSections } from './new-tab-layout';

// 別拡張が新しいタブを置き換える。本体のWeb版連携とは異なる送信元・メッセージを使う。
export { companionId };
export function fromNewTab(sender: chrome.runtime.MessageSender) {
  return (
    sender.id === companionId &&
    sender.url === 'chrome-extension://' + companionId + '/new-tab.html' &&
    sender.frameId === 0 &&
    sender.tab?.id != null &&
    !sender.tab.incognito &&
    sender.documentLifecycle === 'active'
  );
}

async function suggestionsEnabled(api: typeof chrome, recent = false) {
  const saved = await api.storage.local.get([newTabSuggestionsKey, searchOnlyKey]);
  return saved[newTabSuggestionsKey] === true && !(recent && saved[searchOnlyKey] === true);
}

export function registerNewTab(
  api: typeof chrome,
  launch: (source?: chrome.tabs.Tab) => Promise<number | undefined>,
) {
  if (!hasPagePanel(api) || !api.runtime.onMessageExternal) return;
  const refresh = () =>
    void api.storage.local
      .get([newTabKey, newTabUnifiedKey, newTabSuggestionsKey, ...homeKeys])
      .then((local) => {
        if (
          showNewTabPins(local) ||
          local[newTabSuggestionsKey] === true ||
          selectedHomeSections(local).length
        )
          return api.runtime.sendMessage(companionId, 'truefav.new-tab.refresh');
      })
      .catch(() => undefined);
  onPinsChanged(refresh);
  subscribe(refresh);
  if (typeof BroadcastChannel !== 'undefined') {
    const ranking = new BroadcastChannel(rankingKey);
    (ranking as BroadcastChannel & { unref?: () => void }).unref?.();
    ranking.onmessage = refresh;
  }
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (
      changes[openTabsKey] ||
      changes[webSearchKey] ||
      changes[newTabSuggestionsKey] ||
      homeKeys.some((key) => changes[key]) ||
      changes[searchFilterKey]
    ) {
      void api.runtime.sendMessage(companionId, 'truefav.new-tab.refresh').catch(() => {});
      return;
    }
    if (!changes[newTabKey] && !changes[newTabUnifiedKey]) return;
    // 表示を解除したときは既に開いているタブからも消す。リンク自体は再照合を経てから渡す。
    void api.storage.local
      .get([newTabKey, newTabUnifiedKey])
      .then((local) => {
        if (
          changes[newTabKey]?.oldValue === true ||
          changes[newTabUnifiedKey]?.oldValue === true ||
          showNewTabPins(local)
        )
          return api.runtime.sendMessage(companionId, 'truefav.new-tab.refresh');
      })
      .catch(() => undefined);
  });
  api.runtime.onMessageExternal.addListener((message, sender, reply) => {
    if (!fromNewTab(sender)) return false;
    if (message === 'truefav.new-tab.ready') {
      reply(true);
      return false;
    }
    if (message === 'truefav.new-tab.pins' || message?.type === 'truefav.new-tab.cards') {
      const modern = message?.type === 'truefav.new-tab.cards';
      newTabPins(api, modern, modern ? message.start : 0).then(reply, () => reply(null));
      return true;
    }
    if (!sender.tab?.active) return false;
    if (message === 'truefav.new-tab.mode') {
      Promise.all([webSearchEnabled(api), suggestionsEnabled(api)]).then(
        ([web, suggestions]) => reply({ web, suggestions }),
        () => reply(null),
      );
      return true;
    }
    const source = sender.tab;
    if (message === 'truefav.new-tab.home') {
      newTabHome(api).then(reply, () => reply(null));
      return true;
    }
    if (message === 'truefav.new-tab.settings') {
      launch(source)
        .then(async (id) => (await visitLibrary(id, { kind: 'new-tab-settings' })) === 'opened')
        .then(reply, () => reply(false));
      return true;
    }
    if (message?.type === 'truefav.new-tab.today') {
      allowedHomeSection(api, message.section)
        .then(
          async (section) =>
            !!section && (await visitLibrary(await launch(source), { kind: 'today', section })) === 'opened',
        )
        .then(reply, () => reply(false));
      return true;
    }
    if (message?.type === 'truefav.new-tab.note') {
      pinnedNoteId(api, message.note)
        .then(
          async (id) => !!id && (await visitLibrary(await launch(source), { kind: 'edit', id })) === 'opened',
        )
        .then(reply, () => reply(false));
      return true;
    }
    if (message?.type === 'truefav.new-tab.switch') {
      suggestionsEnabled(api)
        .then((ok) => (ok ? activateTab(api, source, message.tabId, message.url) : false))
        .then(reply, () => reply(false));
      return true;
    }
    if (message?.type === 'truefav.new-tab.chosen' && typeof message.url === 'string') {
      suggestionsEnabled(api)
        .then(async (enabled) => {
          if (!enabled) return false;
          await recordSearchChoice(message.url);
          return true;
        })
        .then(reply, () => reply(false));
      return true;
    }
    if (typeof message?.text !== 'string' || message.text.length > 512) return false;
    const text = message.text.trim();
    if (message.type === 'truefav.new-tab.suggest') {
      const recent = message.text === '' && message.recent === true;
      suggestionsEnabled(api, recent)
        .then(async (enabled) => {
          if (!enabled) return [];
          if (!text && !recent) return [];
          const rows = recent
            ? await recentLinks(api, message.includeTabs === true ? source : undefined)
            : message.includeTabs === true
              ? await searchSuggestions(api, text, source)
              : await quickLinks(api, text);
          return (await suggestionsEnabled(api, recent)) ? rows : [];
        })
        .then(reply, () => reply([]));
      return true;
    }
    if (message.type === 'truefav.new-tab.run' && (message.action === 'web' || message.action === 'url')) {
      runSearch(api, launch, sender.tab, text, message.action, 'currentTab').then(reply, () => reply(false));
      return true;
    }
    if (message.type !== 'truefav.new-tab.open') return false;
    launch(sender.tab)
      .then(async (tabId) =>
        text ? (await visitLibrary(tabId, { kind: 'lookup', text })) === 'opened' : true,
      )
      .then(reply, () => reply(false));
    return true;
  });
}
