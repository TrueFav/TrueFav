import { newTabSuggestionsKey, webSearchEnabled, webSearchKey, searchFilterKey } from './quick-search';
import { quickLinks, searchSuggestions } from './quick-search-results';
import { activateTab } from './open-tabs';
import { openTabsKey } from './quick-search';
import { runSearch } from './search-command';
import { companionId } from './launcher-protocol';
import { hasPagePanel } from './page-panel';
import { linkPins, linkPinsKey, newTabKey } from './side-panel';
import { readPinnedLinks } from './repository';
import { safeUrl } from './validation';
import { visitLibrary } from './library-visit';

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

async function pins(api: typeof chrome) {
  const local = await api.storage.local.get([linkPinsKey, newTabKey]);
  if (local[newTabKey] !== true) return { enabled: false, links: [] };
  const ids = linkPins(local[linkPinsKey]);
  const links = (await readPinnedLinks(ids)).filter(({ url }) => {
    const href = safeUrl(url);
    return href && !/(^|\.)(truefav|deleted)\.invalid\.?$/i.test(new URL(href).hostname);
  });
  return { enabled: true, links };
}

async function suggestionsEnabled(api: typeof chrome) {
  return (await api.storage.local.get(newTabSuggestionsKey))[newTabSuggestionsKey] === true;
}

export function registerNewTab(
  api: typeof chrome,
  launch: (source?: chrome.tabs.Tab) => Promise<number | undefined>,
) {
  if (!hasPagePanel(api) || !api.runtime.onMessageExternal) return;
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (
      changes[openTabsKey] ||
      changes[webSearchKey] ||
      changes[newTabSuggestionsKey] ||
      changes[searchFilterKey]
    ) {
      void api.runtime.sendMessage(companionId, 'truefav.new-tab.refresh').catch(() => {});
      return;
    }
    if (!changes[newTabKey] && !changes[linkPinsKey]) return;
    // 表示を解除したときは既に開いているタブからも消す。リンク自体は再照合を経てから渡す。
    void api.storage.local
      .get(newTabKey)
      .then((local) => {
        if (changes[newTabKey]?.oldValue === true || local[newTabKey] === true)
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
    if (message === 'truefav.new-tab.pins') {
      pins(api).then(reply, () => reply(null));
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
    if (message?.type === 'truefav.new-tab.switch') {
      suggestionsEnabled(api)
        .then((ok) => (ok ? activateTab(api, source, message.tabId, message.url) : false))
        .then(reply, () => reply(false));
      return true;
    }
    if (typeof message?.text !== 'string' || message.text.length > 512) return false;
    const text = message.text.trim();
    if (message.type === 'truefav.new-tab.suggest') {
      suggestionsEnabled(api)
        .then(async (enabled) => {
          if (!enabled || !text) return [];
          const rows =
            message.includeTabs === true
              ? await searchSuggestions(api, text, source)
              : await quickLinks(api, text);
          return (await suggestionsEnabled(api)) ? rows : [];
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
