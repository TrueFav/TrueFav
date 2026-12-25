import { domainTag } from './domain-tags';
import { fileType, isFileService } from './file-links';
import { checkTarget } from './link-check';
import { captureOrigins, mastodonStatus } from './social';
import { isVideoPage, normalizeVideoThumbnail } from './video-thumbnail';
import { isSeigaPage, normalizeSeigaThumbnail } from '../integrations/niconico/thumbnail';

const socialSites = [...Object.values(captureOrigins).map(domainTag), 'twitter.com'];

// 記事URLや画像配信のサイズ指定は残し、認証用や共有用のキーを含むURLは扱わない。
function publicLink(value: string) {
  if (typeof value !== 'string' || /[\p{Cc}\p{Bidi_Control}]/u.test(value)) return;
  const url = checkTarget(value);
  if (!url || url.protocol !== 'https:' || isFileService(url.href)) return;
  for (const key of url.searchParams.keys()) {
    if (
      /token|secret|password|credential|signature|auth(?!or$)|session|apikey|rlkey|resourcekey|^x-(?:amz|goog)-/i.test(
        key,
      ) ||
      /(?:^|[-_])(?:code|key|sig|jwt|pass|state|ticket|policy)(?:$|[-_])/i.test(key)
    )
      return;
  }
  if (
    /\/(?:oauth2?|auth|login|logout|sign[-_]?out|unsubscribe|reset[-_]?password|token|invite)(?:[/.;]|$)/i.test(
      url.pathname,
    )
  )
    return;
  return url;
}

// SNS専用の取得処理や、ファイルのリンク登録で定めた通信範囲を広げない。
function publicPage(pageUrl: string) {
  const url = publicLink(pageUrl);
  if (!url || mastodonStatus(url.pathname) || /^\/notes\/[\w-]+\/?$/.test(url.pathname)) return;
  const site = domainTag(url.href);
  if (socialSites.some((known) => site === known || url.hostname.endsWith('.' + known))) return;
  return url;
}

// 本人が画像自体へのリンクの表示を選んだときだけ使う。HTMLや認証付きのURLは調べない。
export function directImageLink(pageUrl: string): string | undefined {
  if (pageUrl.length > 4096 || !/\.(?:jpe?g|png|gif|webp|avif)$/i.test(pageUrl) || /[?#]/.test(pageUrl))
    return;
  const url = publicPage(pageUrl);
  if (!url || /(?:^|\.)(?:twimg\.com|pximg\.net|phixiv\.net|ytimg\.com|nimg\.jp)$/.test(url.hostname)) return;
  return url.href;
}

export function pageImageTarget(pageUrl: string): URL | undefined {
  const url = publicPage(pageUrl);
  if (!url) return;
  const name = url.pathname.split('/').at(-1) ?? '';
  if (fileType(name) !== 'other' && !/\.html?$/i.test(name)) return;
  return url;
}

export function isSocialThumbnailPage(url: string) {
  return isVideoPage(url) || isSeigaPage(url);
}

// 同期や取り込みでも同じ検査を行う。空文字は自動の表紙を外した利用者の選択。
export function normalizePageImage(pageUrl: string, input: unknown): string | undefined {
  if (typeof input !== 'string' || input.length > 4096) return;
  if (isSeigaPage(pageUrl)) return normalizeSeigaThumbnail(pageUrl, input);
  const page = pageImageTarget(pageUrl);
  if (!page) return normalizeVideoThumbnail(pageUrl, input);
  if (input === '') return '';
  const image = publicLink(input);
  if (image && image.href !== page.href && image.href.length <= 4096) return image.href;
}

// chrome.scripting で単独実行する。画像は読み込まず、候補のURLだけを呼び出し側へ返す。
// 開いているページから取得する場合も、保存前に必ず normalizePageImage を通す。
export function readPageImage(
  source: Document | DocumentFragment | null,
  pageUrl: string,
): string | undefined {
  if (!source && (typeof document === 'undefined' || document.location.href !== pageUrl)) return;
  const root = source ?? document;
  const head = 'head' in root ? root.head : root;
  if (!head) return;
  let base = pageUrl;
  const href = head.querySelector('base[href]')?.getAttribute('href');
  if (href) {
    try {
      base = new URL(href, pageUrl).href;
    } catch {
      // 不正なbaseの場合は元のページのURLを使う。
    }
  }

  const priority = ['og:image', 'og:image:secure_url', 'og:image:url', 'twitter:image', 'twitter:image:src'];
  let best = priority.length;
  let candidate: string | undefined;
  for (const meta of head.querySelectorAll('meta[content]')) {
    const key = meta.getAttribute('property') || meta.getAttribute('name');
    if (!key) continue;
    const rank = priority.indexOf(key.trim().toLowerCase());
    if (rank < 0 || rank >= best) continue;
    const src = meta.getAttribute('content')?.trim();
    if (!src || src.length > 4096 || /^[?#]/.test(src) || /[\\\p{Cc}]/u.test(src)) continue;
    let image: URL;
    try {
      image = new URL(src, base);
    } catch {
      continue;
    }
    if (image.protocol !== 'https:' || image.username || image.password || image.port) continue;
    image.hash = '';
    if (image.href === pageUrl.split('#')[0] || image.href.length > 4096) continue;
    candidate = image.href;
    best = rank;
    if (!best) break;
  }
  return candidate;
}

// Content-Length は圧縮後の転送量の場合がある。展開済みの先頭256KiBまでに限り、本文は読まない。
async function readHead(response: Response, signal: AbortSignal) {
  const type = response.headers.get('Content-Type') ?? '';
  if (!response.ok || response.redirected || !response.body || !/^text\/html\s*(?:;|$)/i.test(type)) return;
  const decoder = new TextDecoder(/charset\s*=\s*["']?([\w-]+)/i.exec(type)?.[1] ?? 'utf-8');
  const reader = response.body.getReader();
  const stop = () => void reader.cancel().catch(() => {});
  signal.addEventListener('abort', stop, { once: true });
  let remaining = 256 * 1024;
  let html = '';
  try {
    while (remaining > 0 && !signal.aborted) {
      const { done, value } = await reader.read();
      if (done) return html + decoder.decode();
      const start = Math.max(0, html.length - 12);
      html += decoder.decode(value.subarray(0, remaining), { stream: true });
      remaining -= value.byteLength;
      const end = html.slice(start).search(/<\/head[\s>]|<body[\s>]/i);
      if (end >= 0) return html.slice(0, start + end);
    }
    return html;
  } finally {
    signal.removeEventListener('abort', stop);
    stop();
  }
}

// 読み取りが許可されたページだけを直接確認する。通信や解析に失敗してもURLの保存は続けられる。
export async function fetchPageImage(pageUrl: string, signal: AbortSignal): Promise<string | undefined> {
  const page = pageImageTarget(pageUrl);
  if (!page || signal.aborted || typeof document === 'undefined' || globalThis.navigator?.onLine === false)
    return;
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal.addEventListener('abort', stop, { once: true });
  const timer = setTimeout(stop, 4000);
  try {
    const response = await fetch(page.href, {
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      cache: 'no-store',
      signal: controller.signal,
    });
    const html = await readHead(response, controller.signal);
    if (!html || controller.signal.aborted) return;
    // templateの中だけで解析し、外部の画像やスクリプトを読み込ませない。
    const template = document.createElement('template');
    template.innerHTML = html;
    return normalizePageImage(page.href, readPageImage(template.content, page.href));
  } catch {
    return;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
    stop();
  }
}
