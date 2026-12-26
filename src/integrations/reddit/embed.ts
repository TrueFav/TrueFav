import { clipPost } from '../../lib/social';
import { validEmbedUrl, type EmbedTarget } from '../embeds/contract';

export function redditEmbed(href: string): EmbedTarget | undefined {
  if (!validEmbedUrl(href)) return;
  const post = clipPost(href);
  if (post?.network !== 'reddit') return;
  // 公式ウィジェットが認識できない省略URLなどでも、投稿そのものは開ける。
  const widget = /^\/(?:r|user)\/\w+\/comments\//.test(new URL(post.url).pathname);
  return { network: 'reddit', url: post.url, mode: widget ? 'widget' : 'external' };
}
