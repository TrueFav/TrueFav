import { webext } from '../lib/extension';
import { phixivStatusImage, phixivStatusUrl } from '../lib/phixiv-lookup';

export const phixivSite = { origins: ['https://www.phixiv.net/*'] };
export const canLookUpCovers = () => !!webext()?.runtime?.id;

// カードの表示のためだけに読む。本文、作者等は使わず、応答は端末や同期先に保存しない。
async function firstImage(id: string, url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    signal,
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    headers: { Accept: 'application/json' },
  });
  const reader = response.body?.getReader();
  if (!reader) return;
  try {
    if (!response.ok || !/^application\/json\s*(;|$)/i.test(response.headers.get('content-type') ?? ''))
      return;
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let size = 0;
    let json = '';
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 256 * 1024) return;
      json += decoder.decode(chunk.value, { stream: true });
    }
    return phixivStatusImage(id, JSON.parse(json + decoder.decode()));
  } finally {
    await reader.cancel().catch(() => {});
  }
}

// 一覧の並べ直しで同じ作品を連続して問い合わせない。タブ内の短期記録に限定。
const recent = new Map<string, { expires: number; image?: string }>();
const watchers = new WeakMap<Element, () => void>();
let observer: IntersectionObserver | undefined;

export function forgetPhixivCovers() {
  recent.clear();
}

export function releasePhixivCovers(container: HTMLElement) {
  for (const frame of container.querySelectorAll('.pixiv-preview')) {
    watchers.get(frame)?.();
  }
}

export function lookupOnDisplay(frame: HTMLElement, id: string, show: (image?: string) => void) {
  const url = phixivStatusUrl(id);
  if (!url || !canLookUpCovers() || typeof IntersectionObserver === 'undefined') return show();
  const controller = new AbortController();
  const stop = () => {
    observer?.unobserve(frame);
    watchers.delete(frame);
    controller.abort();
  };
  watchers.set(frame, stop);
  async function resolve() {
    observer?.unobserve(frame);
    const cached = recent.get(id);
    let image: string | undefined;
    const timeout = setTimeout(() => controller.abort(), 4500);
    try {
      if (!(await webext().permissions.contains(phixivSite)) || controller.signal.aborted) return;
      if (cached && cached.expires > Date.now()) image = cached.image;
      else {
        image = await firstImage(id, url!, controller.signal);
        if (controller.signal.aborted) return;
        if (recent.size >= 256) recent.delete(recent.keys().next().value!);
        recent.set(id, { image, expires: Date.now() + (image ? 300_000 : 30_000) });
      }
    } catch {
      // タイムアウトや予期しない応答は従来の候補へ戻す。
    } finally {
      clearTimeout(timeout);
      if (watchers.delete(frame) && frame.isConnected) show(image);
    }
  }
  observer ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) starts.get(entry.target)?.();
    }
  });
  starts.set(frame, () => {
    starts.delete(frame);
    if (frame.isConnected && watchers.has(frame)) void resolve();
    else stop();
  });
  observer.observe(frame);
}

const starts = new WeakMap<Element, () => void>();
