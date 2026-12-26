import { mediaPost } from '../../lib/social';
import { tiktokShortRequest, type ShortLinkResolver } from '../../lib/short-link';

// 端末は1回分の転送先だけを返す。次の通信を行ってよいかは毎回ここで判断する。
export function tiktokShortLinks(redirect: (url: string) => Promise<string>): ShortLinkResolver {
  return {
    service: 'tiktok',
    matches: (url) => !!tiktokShortRequest(url),
    async resolve(url, active) {
      let next = tiktokShortRequest(url);
      const visited = new Set<string>();
      while (next && !visited.has(next) && visited.size < 2) {
        if (!active()) return;
        visited.add(next);
        const location = await redirect(next);
        if (!location || location.length > 8192 || /[\\\s]/.test(location)) return;
        // モバイル用の投稿URLも既存の動画・写真の形式判定に通す。
        const target = location.replace(/^https:\/\/m\.tiktok\.com\//, 'https://www.tiktok.com/');
        const post = mediaPost(target);
        if (post?.network === 'tiktok') return post.url;
        next = tiktokShortRequest(location);
      }
    },
  };
}
