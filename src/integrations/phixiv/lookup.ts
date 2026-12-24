import type { ArtworkStatusReader } from '../artwork';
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

// 制限の通知は作品ごとではなくタブ内で共有。期限が過ぎても自動再送しない。
let pausedUntil = 0;
function pause(header?: string | null) {
  const retry = header?.trim() ?? '';
  const now = Date.now();
  const until = /^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry);
  pausedUntil = Math.max(pausedUntil, Number.isFinite(until) && until > now ? until : now + 60_000);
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
  if (response.status === 429 || response.status === 503) pause(response.headers.get('Retry-After'));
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
const waiting = new Set<Element>();
const active = new Set<Element>();
let observer: IntersectionObserver | undefined;

// 同じタブでは、表示中の作品の照会から画像の読み込みまでを合わせて2件まで。
function startVisible() {
  for (const frame of waiting) {
    if (active.size >= 2) break;
    waiting.delete(frame);
    const start = starts.get(frame);
    if (!start) continue;
    active.add(frame);
    start();
  }
}

export function forgetPhixivCovers() {
  recent.clear();
  waiting.clear();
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
  readStatus?: ArtworkStatusReader,
) {
  watchers.get(frame)?.();
  if (!isEnabled()) return show();
  const extension = canLookUpCovers();
  if (typeof IntersectionObserver === 'undefined') return show(extension ? undefined : knownImage);
  const url = knownImage ? undefined : phixivStatusUrl(id);
  if (!knownImage && (!url || (!extension && !readStatus))) return show();
  const controller = new AbortController();
  let loading: HTMLImageElement | undefined;
  let imageTimer: ReturnType<typeof setTimeout> | undefined;
  const stop = (fallback = false, failure?: LookupFailure) => {
    if (watchers.get(frame) !== stop) return;
    observer?.unobserve(frame);
    starts.delete(frame);
    waiting.delete(frame);
    watchers.delete(frame);
    if (active.delete(frame)) queueMicrotask(startVisible);
    clearTimeout(imageTimer);
    controller.abort();
    if (loading && !loading.complete) loading.removeAttribute('src');
    if (fallback && frame.isConnected) show(undefined, failure);
  };
  const canContinue = () =>
    !controller.signal.aborted && frame.isConnected && isEnabled() && Date.now() >= pausedUntil;
  watchers.set(frame, stop);
  function present(image?: string, failure?: LookupFailure) {
    if (watchers.get(frame) !== stop) return;
    if (!image || !canContinue()) return stop(true, failure);
    show(image);
    // 失効したURLからの復旧処理が、同じ枠を新しい照会で置き換える場合がある。
    if (watchers.get(frame) !== stop) return;
    const img =
      typeof HTMLImageElement !== 'undefined' && frame instanceof HTMLImageElement
        ? frame
        : frame.querySelector('img');
    if (!img || img.src !== image || img.complete) return stop();
    loading = img;
    const done = () => {
      loading = undefined;
      stop();
    };
    const options = { capture: true, signal: controller.signal };
    img.addEventListener('load', done, options);
    img.addEventListener('error', done, options);
    imageTimer = setTimeout(() => stop(true, 'timeout'), 25_000);
  }
  async function resolve() {
    const cached = recent.get(id);
    let image: string | undefined;
    let failure: LookupFailure | undefined;
    // 権限の確認が返らない場合も、ほかの作品を待たせ続けない。
    const timeout = setTimeout(() => stop(true, 'timeout'), 10_000);
    try {
      // 設定だけが残る場合がある。保存済みの画像URLも許可を確認してから渡す。
      const access = readStatus ? 'allowed' : await phixivAccess();
      if (!canContinue()) return;
      if (access !== 'allowed') {
        failure = access;
        return;
      }
      if (knownImage) image = knownImage;
      else if (cached && cached.expires > Date.now()) image = cached.image;
      else {
        if (readStatus) {
          const response = await readStatus(id, controller.signal);
          if (response.status === 429 || response.status === 503) pause(response.retryAfter);
          if (response.status === 200) image = phixivStatusImage(id, response.data);
        } else image = await firstImage(id, url!, controller.signal);
        if (!canContinue()) return;
        if (recent.size >= 256) recent.delete(recent.keys().next().value!);
        recent.set(id, { image, expires: Date.now() + (image ? 300_000 : 30_000) });
      }
    } catch {
      // タイムアウトや予期しない応答は従来の候補へ戻す。
    } finally {
      clearTimeout(timeout);
      present(image, failure);
    }
  }
  observer ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting && starts.has(entry.target)) waiting.add(entry.target);
      else waiting.delete(entry.target);
    }
    startVisible();
  });
  starts.set(frame, () => {
    observer?.unobserve(frame);
    starts.delete(frame);
    if (!canContinue()) return stop(true);
    if (knownImage && !extension) present(knownImage);
    else void resolve();
  });
  observer.observe(frame);
}

// 拡張と同じ表示判定・同時実行数・応答検証・一時キャッシュを使う。
// ブラウザの権限と端末での許可は別々に確認する。
export const deviceLookup = {
  start(
    frame: HTMLElement,
    id: string,
    enabled: () => boolean,
    show: (url?: string) => void,
    read: ArtworkStatusReader,
  ) {
    lookupOnDisplay(frame, id, enabled, show, undefined, read);
    const stop = watchers.get(frame);
    return () => stop?.();
  },
  clear: forgetPhixivCovers,
};
