import { validEmbedUrl } from '../integrations/embeds/contract';
import { shortPlugin, type ShortService } from '../integrations/embeds/short-embed';

function extensionApi() {
  const api = globalThis.chrome;
  const id = api?.runtime?.id;
  if (id && globalThis.location?.origin === 'chrome-extension://' + id) return api;
}

// ブラウザ側から権限が取り消されたら、確認済みの転送先も使い回さない。
export function watchShortPermissions(service: ShortService, clear: () => void) {
  const api = extensionApi();
  const plugin = shortPlugin(service);
  if (!api || !plugin) return;
  const includesSource = (origin: string) => {
    if (origin === '<all_urls>') return true;
    const pattern = /^(?:https|\*):\/\/([^/]+)\//.exec(origin)?.[1];
    if (!pattern) return false;
    if (pattern === '*') return true;
    const domain = pattern.replace(/^\*\./, '');
    return plugin.hosts.some(
      (host) => host === domain || (pattern !== domain && host.endsWith('.' + domain)),
    );
  };
  api.permissions.onRemoved.addListener(({ permissions, origins }) => {
    if (permissions?.includes('webRequest') || origins?.some(includesSource)) clear();
  });
}

// 自動確認を有効にする操作のときだけ、選んだサービスの短縮元をまとめて許可する。
export async function allowAutomaticShortLinks(service: ShortService): Promise<boolean> {
  const api = extensionApi();
  const plugin = shortPlugin(service);
  if (!api || !plugin) return false;
  try {
    const granted = await api.permissions.request({
      permissions: ['webRequest'],
      origins: plugin.hosts.map((host) => 'https://' + host + '/*'),
    });
    return granted && !!api.webRequest?.onBeforeRedirect;
  } catch {
    return false;
  }
}

// 手動の先頭1回だけ許可を要求する。自動確認と2段目は許可済みのホストに限る。
export async function extensionShortRedirect(
  service: ShortService,
  url: string,
  first = true,
  signal?: AbortSignal,
): Promise<string> {
  const api = extensionApi();
  if (!api || signal?.aborted || !validEmbedUrl(url)) return '';
  if (shortPlugin(service)?.request(url) !== url) return '';

  try {
    const permission: chrome.permissions.Permissions = {
      permissions: ['webRequest'],
      origins: [new URL(url).origin + '/*'],
    };
    const allowed = first
      ? await api.permissions.request(permission)
      : await api.permissions.contains(permission);
    if (!allowed || signal?.aborted || !api.webRequest?.onBeforeRedirect) return '';
    return await readRedirect(url, 'chrome-extension://' + api.runtime.id, signal);
  } catch {
    // 拒否、権限の取り消し、通信失敗時は元のリンクだけ残す。
    return '';
  }
}

// manual の応答では Location が非公開。転送先を開かず、同じ拡張からの転送通知だけを読む。
async function readRedirect(url: string, initiator: string, signal?: AbortSignal): Promise<string> {
  const redirects = chrome.webRequest.onBeforeRedirect;
  let receive!: (value: string) => void;
  const target = new Promise<string>((resolve) => {
    receive = resolve;
  });
  const onRedirect = (event: chrome.webRequest.OnBeforeRedirectDetails) => {
    if (
      event.initiator !== initiator ||
      event.url !== url ||
      event.method !== 'GET' ||
      ![301, 302, 303, 307, 308].includes(event.statusCode)
    )
      return;
    receive(validEmbedUrl(event.redirectUrl) ? event.redirectUrl : '');
  };
  const controller = new AbortController();
  // fetchと転送通知のどちらを待っていても、画面が閉じたら終了する。
  const stop = () => {
    controller.abort();
    receive('');
  };
  const timer = setTimeout(stop, 5000);
  signal?.addEventListener('abort', stop, { once: true });
  try {
    redirects.addListener(onRedirect, { urls: [url], types: ['xmlhttprequest'] });
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (response.type !== 'opaqueredirect') {
      await response.body?.cancel();
      return '';
    }
    // 応答と通知の到着順には依存しない。
    const href = await target;
    return controller.signal.aborted ? '' : href;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
    redirects.removeListener(onRedirect);
  }
}
