import type { Favorite } from './types';
import { noteHost } from './note-url';

const nicoVideo = 'nicovideo.jp';
const nicoArt = 'seiga.nicovideo.jp';
const hostname = (value: string) =>
  value
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/\.$/, '');

// モバイル版、地域別のサイト、短縮 URL にも同じ手動保存のルールを適用する。
export const manualOnlyDomains = [
  'instagram.com',
  'instagr.am',
  'threads.com',
  'threads.net',
  'facebook.com',
  'fb.com',
  'fb.me',
  'fb.watch',
  'reddit.com',
  'redd.it',
];

export function isManualOnlyUrl(url: string): boolean {
  let host: string;
  try {
    host = hostname(new URL(url).hostname);
  } catch {
    return false;
  }
  return manualOnlyDomains.some((site) => host === site || host.endsWith('.' + site));
}

// 同じサービスだと分かるホスト名だけをまとめる。汎用の短縮 URL や、個々の分散型 SNS のサーバーは分ける。
const aliases = new Map([
  ['twitter.com', 'x.com'],
  ['mobile.twitter.com', 'x.com'],
  ['mobile.x.com', 'x.com'],
  ['m.pixiv.net', 'pixiv.net'],
  ['m.tiktok.com', 'tiktok.com'],
  ['vm.tiktok.com', 'tiktok.com'],
  ['vt.tiktok.com', 'tiktok.com'],
  ['m.instagram.com', 'instagram.com'],
  ['instagr.am', 'instagram.com'],
  ['old.reddit.com', 'reddit.com'],
  ['new.reddit.com', 'reddit.com'],
  ['m.reddit.com', 'reddit.com'],
  ['mobile.reddit.com', 'reddit.com'],
  ['redd.it', 'reddit.com'],
  ['threads.net', 'threads.com'],
  ['m.threads.net', 'threads.com'],
  ['m.threads.com', 'threads.com'],
  ['m.facebook.com', 'facebook.com'],
  ['mobile.facebook.com', 'facebook.com'],
  ['mbasic.facebook.com', 'facebook.com'],
  ['web.facebook.com', 'facebook.com'],
  ['fb.com', 'facebook.com'],
  ['fb.me', 'facebook.com'],
  ['fb.watch', 'facebook.com'],
]);

// まとめるのは表示名だけ。元の URL、カードの ID、サイトへのアクセス権は変えない。
export function siteName(value: string) {
  const host = hostname(value);
  if (host === 'files.truefav.invalid' || host === noteHost) return '';
  const canonical = aliases.get(host);
  if (canonical) return canonical;
  if (host === 'youtu.be' || host === 'youtube-nocookie.com' || /^(?:[a-z0-9-]+\.)*youtube\.com$/.test(host))
    return 'youtube.com';
  if (host === 'nico.ms' || /^(?:sp|m|mobile)\.nicovideo\.jp$/.test(host)) return nicoVideo;
  if (/^(?:sp|m|mobile)\.seiga\.nicovideo\.jp$/.test(host)) return nicoArt;
  return host.length <= 80 ? host : '';
}

export function domainTag(url: string) {
  if (!url) return '';
  const page = new URL(url);
  if (hostname(page.hostname) === 'nico.ms' && /^\/(?:seiga\/)?im[1-9]\d*\/?$/.test(page.pathname))
    return nicoArt;
  return siteName(page.hostname);
}

// nico.ms は動画と静画に共通の短縮 URL。どちらに数えるかはカード自身のリンク先で決める。
export function isSiteTag(value: string, site: string) {
  return !!site && (siteName(value) === site || (site === nicoArt && hostname(value) === 'nico.ms'));
}

export function sourceSite(item: Pick<Favorite, 'url' | 'tags'>) {
  if (!item.tags.length) return;
  const site = domainTag(item.url);
  if (site && item.tags.some((tag) => isSiteTag(tag, site))) return site;
}

export function withDomainTag(url: string, tags: string[]) {
  const tag = domainTag(url);
  if (!tag || tags.length >= 32 || tags.some((t) => isSiteTag(t, tag))) return tags;
  return [...tags, tag];
}

export function unorganized(item: Favorite) {
  if (!item.tags.length) return true;
  const site = domainTag(item.url);
  return item.tags.every((tag) => isSiteTag(tag, site));
}
