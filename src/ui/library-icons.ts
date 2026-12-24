import { webext } from '../lib/extension';
import { hasPagePanel } from '../lib/page-panel';
import { pageImageTarget } from '../lib/page-image';
import { safeUrl } from '../lib/validation';
import { el } from './elements';
import { isDemo, web } from './library-state';
import { chromeSiteIcon, watchSiteIcons } from './site-icons';
import { watchWebIcons } from './web-icon-settings';

// 旧版のワーカーが残っている間は、通常の画像リクエストにCookieが付くのを防ぐ。
let worker: ServiceWorker | null;
let ready: Promise<boolean>;
function privateIconRequests() {
  const current = navigator.serviceWorker?.controller;
  if (!current) return false;
  if (current === worker) return ready;
  worker = current;
  ready = new Promise<boolean>((resolve) => {
    const channel = new MessageChannel();
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), 1500);
    channel.port1.onmessage = (event) => finish(event.data === true);
    current.postMessage('truefav:site-icons', [channel.port2]);
  });
  return ready;
}

const pending = new WeakMap<HTMLImageElement, AbortController>();
let visible: IntersectionObserver | undefined;
type DeviceIcon = (host: string, signal: AbortSignal) => Promise<string | false>;
async function loadWebIcon(image: HTMLImageElement, url: string, device?: DeviceIcon) {
  const task = new AbortController();
  pending.set(image, task);
  try {
    if (device) {
      const icon = await device(new URL(url).hostname, task.signal);
      if (task.signal.aborted || !image.isConnected) return;
      if (icon) image.src = icon;
      else image.remove();
      return;
    }
    const supported = await privateIconRequests();
    if (!image.isConnected || task.signal.aborted) return;
    if (supported && worker === navigator.serviceWorker.controller) {
      image.src = url;
      return;
    }
    // ワーカーが使えないときは、保存先が読み取りを許可している画像だけを使う。
    const response = await fetch(url, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      cache: 'force-cache',
      signal: task.signal,
    });
    if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) throw Error();
    const blob = await response.blob();
    if (!image.isConnected || task.signal.aborted) return;
    const src = URL.createObjectURL(blob);
    try {
      image.src = src;
      await image.decode();
    } finally {
      URL.revokeObjectURL(src);
    }
  } catch {
    image.remove();
  } finally {
    pending.delete(image);
  }
}

function removeIcon(avatar: HTMLElement) {
  visible?.unobserve(avatar);
  const image = avatar.querySelector<HTMLImageElement>('img.library-favicon');
  if (!image) return;
  pending.get(image)?.abort();
  image.removeAttribute('src');
  image.remove();
}

export function releaseLibraryIcons(container: HTMLElement) {
  for (const avatar of container.querySelectorAll<HTMLElement>('.library-site')) removeIcon(avatar);
}

// モバイルはプロファイル別の設定を渡し、拡張用の権限には触れない。
export function createLibraryIcons(mobile?: { watch: typeof watchWebIcons; device?: DeviceIcon }) {
  const fromSites = !!mobile || web;
  if (isDemo) return;
  const api = webext();
  if (!fromSites && !hasPagePanel(api)) return;
  const links = new WeakMap<HTMLElement, string>();
  let enabled = false;
  function show(avatar: HTMLElement) {
    const url = links.get(avatar);
    if (!enabled || !url || avatar.querySelector('img')) return;
    const image = fromSites ? el('img') : chromeSiteIcon(api, url, 32);
    image.className = 'library-favicon';
    image.alt = '';
    image.onload = () => image.classList.add('loaded');
    avatar.append(image);
    if (fromSites) {
      image.referrerPolicy = 'no-referrer';
      image.onerror = () => image.remove();
      void loadWebIcon(image, url, mobile?.device);
    }
  }
  function apply(avatar: HTMLElement) {
    if (!enabled) removeIcon(avatar);
    else if (fromSites) visible?.observe(avatar);
    else show(avatar);
  }
  // 設定の切り替えで一覧全体を描き直すと、編集中のメモや選択位置が失われる。
  function changed(on: boolean) {
    if (enabled === on) return;
    enabled = on;
    document.querySelectorAll<HTMLElement>('.library-site').forEach(apply);
  }
  if (fromSites) {
    if (typeof IntersectionObserver === 'undefined') return;
    visible = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting || !target.isConnected) continue;
        visible?.unobserve(target);
        show(target as HTMLElement);
      }
    });
    (mobile?.watch ?? watchWebIcons)(changed);
  } else watchSiteIcons(api, changed);
  return (avatar: HTMLElement, href: string) => {
    let url = safeUrl(href);
    if (fromSites) {
      const page = pageImageTarget(url);
      if (!page || page.origin === location.origin) return;
      url = page.origin + '/favicon.ico';
    }
    if (!url) return;
    links.set(avatar, url);
    avatar.classList.add('library-site');
    if (enabled) apply(avatar);
  };
}
