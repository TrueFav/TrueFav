import { panelSender } from './page-panel';

// scripting に渡す関数なので、閉じたShadow DOMの作成も終了処理もこの中だけで完結させる。
async function mountSearch(ticket: string) {
  if (self !== top || document.hidden || chrome.extension?.inIncognitoContext) return false;
  const env = globalThis as typeof globalThis & { truefavCloseSearch?: () => void };
  if (env.truefavCloseSearch) {
    env.truefavCloseSearch();
    return true;
  }
  const before = document.activeElement;
  const host = document.createElement('div');
  host.style.cssText =
    'all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;display:grid!important;place-items:center!important;background:rgba(42,31,23,.32)!important;color-scheme:light!important';
  const shadow = host.attachShadow({ mode: 'closed' });
  const frame = document.createElement('iframe');
  frame.style.cssText =
    'width:min(640px,calc(100vw - 24px));height:min(458px,calc(100dvh - 24px));border:0;border-radius:18px;box-shadow:0 18px 80px #20100640;background:#fffdfa';
  frame.title = 'TrueFav';
  frame.referrerPolicy = 'no-referrer';
  frame.src = chrome.runtime.getURL('page-panel.html');
  const channel = new MessageChannel();
  const events = new AbortController();
  const { signal } = events;
  let ready = false;
  const timer = window.setTimeout(() => {
    if (!ready) {
      close();
      if (chrome.runtime?.id)
        void chrome.runtime.sendMessage({ type: 'truefav:quick-search:fallback', ticket }).catch(() => {});
    }
  }, 2800);
  function close() {
    if (signal.aborted) return;
    clearTimeout(timer);
    events.abort();
    channel.port1.close();
    host.remove();
    delete env.truefavCloseSearch;
    if (before instanceof HTMLElement && before.isConnected && !document.hidden)
      before.focus({ preventScroll: true });
  }
  env.truefavCloseSearch = close;
  frame.onload = () => {
    if (ready) return close();
    frame.contentWindow?.postMessage({ quickSearch: ticket }, 'chrome-extension://' + chrome.runtime.id, [
      channel.port2,
    ]);
  };
  channel.port1.onmessage = ({ data }) => {
    if (data === 'close') close();
    if (data === 'ready') {
      ready = true;
      clearTimeout(timer);
      frame.contentWindow?.focus();
      channel.port1.postMessage('focus');
    }
  };
  host.addEventListener(
    'pointerdown',
    (event) => {
      if (event.isTrusted && event.target === host) close();
    },
    { signal },
  );
  window.addEventListener('pagehide', close, { signal });
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) close();
    },
    { signal },
  );
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && event.isTrusted && !event.isComposing) close();
    },
    { signal },
  );
  shadow.append(frame);
  document.documentElement.append(host);
  return true;
}

async function popup(api: typeof chrome, tab: chrome.tabs.Tab) {
  const parent = await api.windows.get(tab.windowId);
  const width = Math.min(660, parent.width ?? 660);
  const height = Math.min(506, parent.height ?? 506);
  await api.windows.create({
    url: api.runtime.getURL('quick-search.html'),
    type: 'popup',
    focused: true,
    width,
    height,
    left: Math.round((parent.left ?? 0) + ((parent.width ?? width) - width) / 2),
    top: Math.round((parent.top ?? 0) + ((parent.height ?? height) - height) / 2),
  });
}

// サイドバーのオン・オフや全タブの開閉には触れない。発行した一度限りの値はURLに残さない。
const tickets = new Map<number, string>();
export async function openSearchWindow(api: typeof chrome, source?: chrome.tabs.Tab) {
  const tab = source ?? (await api.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  if (!tab || tab.incognito || tab.id == null || !tab.active) return;
  const id = tab.id;
  if (/^https?:\/\//.test(tab.url ?? '')) {
    const ticket = crypto.randomUUID();
    tickets.set(id, ticket);
    setTimeout(() => {
      if (tickets.get(id) === ticket) tickets.delete(id);
    }, 10000);
    const [result] = await api.scripting
      .executeScript({ target: { tabId: id }, func: mountSearch, args: [ticket] })
      .catch(() => []);
    if (result?.result === true) return;
    tickets.delete(id);
  }
  await popup(api, tab);
}

export function registerSearchWindow(api: typeof chrome) {
  api.runtime.onMessage.addListener((message, sender, reply) => {
    const tab = sender.tab;
    if (
      !tab?.active ||
      tab.incognito ||
      tab.id == null ||
      sender.id !== api.runtime.id ||
      typeof message?.ticket !== 'string' ||
      tickets.get(tab.id) !== message.ticket
    )
      return false;
    if (message.type === 'truefav:quick-search:claim' && panelSender(api, sender)) {
      tickets.delete(tab.id);
      reply(true);
    } else if (
      message.type === 'truefav:quick-search:fallback' &&
      sender.frameId === 0 &&
      /^https?:\/\//.test(sender.url ?? '')
    ) {
      tickets.delete(tab.id);
      void popup(api, tab).catch(() => {});
    }
    return false;
  });
}
