import { webext } from '../../lib/extension';
import { phixivStatusImage, phixivStatusUrl } from './status';

export const phixivSite = { origins: ['https://www.phixiv.net/*'] };
export const canLookUpCovers = () => !!webext()?.runtime?.id;

export async function phixivAccess() {
  try {
    return (await webext().permissions.contains(phixivSite)) ? 'allowed' : 'permission';
  } catch {
    return 'unchecked';
  }
}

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
const watchers = new Map<Element, (fallback?: boolean) => void>();
const starts = new WeakMap<Element, () => void>();
let observer: IntersectionObserver | undefined;

export function forgetPhixivCovers() {
  recent.clear();
  // 一覧の再描画だけでは、関連カードなどの表示待ちや照会中の処理は止まらない。
  for (const stop of [...watchers.values()]) stop(true);
  observer = undefined;
}

export function releasePhixivCovers(container: HTMLElement) {
  for (const frame of container.querySelectorAll('.pixiv-preview')) {
    watchers.get(frame)?.();
  }
}

export type LookupFailure = 'permission' | 'unchecked' | 'timeout';

export function lookupOnDisplay(
  frame: HTMLElement,
  id: string,
  isEnabled: () => boolean,
  show: (image?: string, failure?: LookupFailure) => void,
  knownImage?: string,
) {
  watchers.get(frame)?.();
  if (!isEnabled()) return show();
  const extension = canLookUpCovers();
  if (typeof IntersectionObserver === 'undefined') return show(extension ? undefined : knownImage);
  const url = knownImage ? undefined : phixivStatusUrl(id);
  if (!knownImage && (!url || !extension)) return show();
  const controller = new AbortController();
  const stop = (fallback = false) => {
    observer?.unobserve(frame);
    starts.delete(frame);
    watchers.delete(frame);
    controller.abort();
    if (fallback && frame.isConnected) show();
  };
  const canContinue = () => !controller.signal.aborted && frame.isConnected && isEnabled();
  watchers.set(frame, stop);
  async function resolve() {
    observer?.unobserve(frame);
    const cached = recent.get(id);
    let image: string | undefined;
    let failure: LookupFailure | undefined;
    const timeout = setTimeout(() => {
      failure = 'timeout';
      controller.abort();
    }, 10000);
    try {
      // 設定だけが残る場合がある。保存済みの画像URLも許可を確認してから渡す。
      const access = await phixivAccess();
      if (!canContinue()) return;
      if (access !== 'allowed') {
        failure = access;
        return;
      }
      if (knownImage) image = knownImage;
      else if (cached && cached.expires > Date.now()) image = cached.image;
      else {
        image = await firstImage(id, url!, controller.signal);
        if (!canContinue()) return;
        if (recent.size >= 256) recent.delete(recent.keys().next().value!);
        recent.set(id, { image, expires: Date.now() + (image ? 300_000 : 30_000) });
      }
    } catch {
      // タイムアウトや予期しない応答は従来の候補へ戻す。
    } finally {
      clearTimeout(timeout);
      if (watchers.get(frame) === stop) {
        watchers.delete(frame);
        if (frame.isConnected) show(canContinue() ? image : undefined, failure);
      }
    }
  }
  observer ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) starts.get(entry.target)?.();
    }
  });
  starts.set(frame, () => {
    starts.delete(frame);
    if (!canContinue()) return stop(true);
    if (knownImage && !extension) {
      stop();
      show(knownImage);
    } else void resolve();
  });
  observer.observe(frame);
}
