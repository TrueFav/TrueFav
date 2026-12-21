import { networkForOrigin, socialLink, type CaptureService } from './social';

// 通知で扱えるのは、そのサイトの投稿への直リンクだけ。検索語や共有用の引数は渡さない。
export function recoveryUrl(site: CaptureService, origin: string, href: string) {
  if (!href || href.length > 4096) return;
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return;
  }
  if (url.origin !== origin || url.protocol !== 'https:' || url.username || url.password) return;
  if (site === 'x') {
    if (origin !== 'https://x.com' && origin !== 'https://twitter.com') return;
    const post = /^\/(\w{1,15})\/status\/([1-9]\d{0,24})\/?$/.exec(url.pathname);
    if (post && post[1].toLowerCase() !== 'i') return origin + '/' + post[1] + '/status/' + post[2];
    return;
  }
  if (networkForOrigin(origin, site) !== site) return;
  if (site === 'youtube' && url.searchParams.getAll('v').length > 1) return;
  if (site === 'pixiv' && url.searchParams.getAll('id').length > 1) return;
  return socialLink(origin, href, site);
}
