import { ARTICLE_LIMIT, extractArticle, type ArticleText } from './article';
import { normalizePageImage, pageImageTarget, readPageImage } from './page-image';
import type { Bookmark } from './types';

export type PageDetails = Partial<Pick<Bookmark, 'title' | 'text' | 'pageImage'>> & { article?: ArticleText };
const maxBytes = 2 * 1024 * 1024;

// 圧縮された応答も展開後のバイト数で制限する。途中までのHTMLを完全な記事と誤認させない。
async function readHtml(response: Response, signal: AbortSignal) {
  const type = response.headers.get('content-type') ?? '';
  if (
    !response.ok ||
    response.redirected ||
    !response.body ||
    !/^text\/html\s*(?:;|$)/i.test(type) ||
    Number(response.headers.get('content-length')) > maxBytes
  )
    return;
  const decoder = new TextDecoder(/charset\s*=\s*["']?([\w-]+)/i.exec(type)?.[1] ?? 'utf-8', { fatal: true });
  const reader = response.body.getReader();
  const cancel = () => void reader.cancel().catch(() => {});
  signal.addEventListener('abort', cancel, { once: true });
  let total = 0;
  let html = '';
  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (done) return html + decoder.decode();
      total += value.byteLength;
      if (total > maxBytes) return;
      html += decoder.decode(value, { stream: true });
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
  }
}

// 解析した要素は画面に挿入しない。画像・スクリプト・フレームの追加リクエストも発生させない。
function parseDetails(html: string, url: string): PageDetails {
  const template = document.createElement('template');
  template.innerHTML = html;
  const root = template.content;
  const meta = (selector: string) => root.querySelector(selector)?.getAttribute('content')?.trim();
  const clip = (s: string, n: number) =>
    s
      .trim()
      .slice(0, n)
      .replace(/[\uD800-\uDBFF]$/, '');
  const title = meta('meta[property="og:title" i]') || root.querySelector('title')?.textContent || '';
  const description =
    meta('meta[name="description" i]') ||
    meta('meta[property="og:description" i]') ||
    meta('meta[name="twitter:description" i]') ||
    '';
  const image = normalizePageImage(url, readPageImage(root, url));
  const article = extractArticle(ARTICLE_LIMIT, root, url);
  return {
    title: clip(title, 2048),
    text: clip(description, 100_000),
    ...(image && { pageImage: image }),
    ...(article && { article: { text: article.text, truncated: article.truncated } }),
  };
}

// 利用者が選んだ保存済みURLだけを直接調べる。転送先やページ内のリンクは追わない。
export async function fetchPageDetails(url: string, signal: AbortSignal): Promise<PageDetails | undefined> {
  const target = pageImageTarget(url);
  if (!target || signal.aborted || typeof document === 'undefined') return;
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal.addEventListener('abort', stop, { once: true });
  const timeout = setTimeout(stop, 10_000);
  try {
    const response = await fetch(target.href, {
      mode: 'cors',
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });
    const html = await readHtml(response, controller.signal);
    if (html && !controller.signal.aborted) return parseDetails(html, target.href);
  } catch {
    // CORS・通信断・文字化けなど、取得できない場合も既存のカードはそのままにする。
    return;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', stop);
    stop();
  }
}
