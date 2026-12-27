import { styleIds } from '../lib/usage-styles';

export const siteOrigin = 'https://truefav.github.io';

// URL 全体や画面の文字列は渡さず、公式の公開ページと既知の操作だけを選ぶ。
export function publicPage(url: URL) {
  if (url.origin !== siteOrigin) return;
  const match = /^\/(about|guide)\/(?:(en|ko|zh-CN|zh-TW)\/)?(?:index\.html)?$/.exec(url.pathname);
  if (!match) return;
  const [, section, locale] = match;
  const language = locale || 'ja';
  const path = '/' + section + '/' + (locale ? locale + '/' : '');
  return {
    page_location: siteOrigin + path,
    page_title: 'TrueFav ' + section + ' (' + language + ')',
    language,
  };
}

export function sourceGroup(referrer: string) {
  if (!referrer) return 'direct';
  try {
    const url = new URL(referrer);
    if (url.origin === siteOrigin) return 'internal';
    if (url.protocol !== 'https:') return 'other';
    const host = url.hostname.replace(/^www\./, '');
    if (['google.co.jp', 'google.com'].includes(host)) return 'google';
    if (['youtube.com', 'm.youtube.com', 'youtu.be'].includes(host)) return 'youtube';
    if (['x.com', 'twitter.com', 't.co'].includes(host)) return 'x';
    if (host === 'chromewebstore.google.com') return 'chrome_store';
    if (host === 'play.google.com') return 'google_play';
    if (host === 'github.com') return 'github';
  } catch {
    return 'other';
  }
  return 'other';
}

export function styleView(hash: string) {
  const style = styleIds.find((id) => hash === '#use-cases-' + id);
  return style ? { name: 'style_view' as const, style } : undefined;
}

export function linkClick(url: URL) {
  if (url.origin === siteOrigin && url.pathname === '/index.html' && url.searchParams.get('demo') === '1')
    return { name: 'demo_click' as const };
  if (url.origin === 'https://chromewebstore.google.com' && url.pathname.startsWith('/detail/'))
    return { name: 'chrome_store_click' as const };
  if (
    url.origin === 'https://play.google.com' &&
    /^\/(?:store\/apps\/details|apps\/testing\/)/.test(url.pathname)
  )
    return { name: 'android_store_click' as const };
}

export type PublicAction = ReturnType<typeof styleView | typeof linkClick>;
export type PageInfo = {
  page: NonNullable<ReturnType<typeof publicPage>>;
  source: ReturnType<typeof sourceGroup>;
};
