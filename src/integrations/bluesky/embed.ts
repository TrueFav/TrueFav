import { blueskyDid, blueskyPost, socialLink, socialOrigins } from '../../lib/social';
import { validEmbedUrl, type EmbedTarget } from '../embeds/contract';
import { resolveBlueskyDid } from './public-post';

// 一覧を組み立てるだけではハンドルを問い合わせない。
export function blueskyEmbed(href: string): EmbedTarget | undefined {
  const url = validEmbedUrl(href) && socialLink(socialOrigins.bluesky, href);
  if (!url) return;
  const post = blueskyPost(new URL(url).pathname);
  if (!post) return;
  const target: EmbedTarget = { network: 'bluesky', url, mode: 'frame' };
  if (blueskyDid.test(post.actor))
    target.src = 'https://embed.bsky.app/embed/' + post.actor + '/app.bsky.feed.post/' + post.key;
  return target;
}

// 利用者が表示を求めた時だけ呼ぶ。ハンドルの持ち主は変わりうるので、DIDは保存しない。
export async function resolveBlueskyEmbed(
  href: string,
  cancel?: AbortSignal,
): Promise<EmbedTarget | undefined> {
  if (cancel?.aborted) return;
  const target = blueskyEmbed(href);
  if (!target || target.src) return target;
  const post = blueskyPost(new URL(target.url).pathname);
  if (!post) return;
  try {
    const timeout = AbortSignal.timeout(6000);
    const signal = cancel ? AbortSignal.any([cancel, timeout]) : timeout;
    const did = await resolveBlueskyDid(post.actor, signal);
    if (did && !signal.aborted)
      return blueskyEmbed(socialOrigins.bluesky + '/profile/' + did + '/post/' + post.key);
  } catch {
    // 通信できなくても元の投稿リンクはそのまま使える。
    return;
  }
}
