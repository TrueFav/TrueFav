import { linkPins, linkPinsKey, newTabKey } from './side-panel';
import { readPinnedLinks } from './repository';
import { safeUrl } from './validation';
import { visitLibrary } from './library-visit';

// 別拡張が新しいタブを置き換える。本体のWeb版連携とは異なる送信元・メッセージを使う。
export const companionId = 'ankmedfilgmajalmkfegjchpecmkneja';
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

export function registerNewTab(
  api: typeof chrome,
  launch: (source?: chrome.tabs.Tab) => Promise<number | undefined>,
) {
  if (!api.sidePanel || !api.runtime.getManifest().side_panel || !api.runtime.onMessageExternal) return;
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || (!changes[newTabKey] && !changes[linkPinsKey])) return;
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
    if (
      message?.type !== 'truefav.new-tab.open' ||
      !sender.tab?.active ||
      typeof message.text !== 'string' ||
      message.text.length > 512
    )
      return false;
    const text = message.text.trim();
    launch(sender.tab)
      .then(async (tabId) =>
        text ? (await visitLibrary(tabId, { kind: 'lookup', text })) === 'opened' : true,
      )
      .then(reply, () => reply(false));
    return true;
  });
}
