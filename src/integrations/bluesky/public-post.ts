import { blueskyDid, blueskyPost } from '../../lib/social';
import { api, field, type PublicPost } from '../public-api';

const xrpc = 'https://public.api.bsky.app/xrpc/';

export async function readBluesky(url: URL, signal: AbortSignal): Promise<PublicPost | undefined> {
  const post = blueskyPost(url.pathname);
  if (!post) return;

  // Bluesky の URL がハンドル名を使っている場合は、投稿の取得に必要な識別子（DID）を調べる。
  const { actor, key } = post;
  const byDid = blueskyDid.test(actor);
  const did = byDid
    ? actor
    : (await api(xrpc + 'com.atproto.identity.resolveHandle?handle=' + encodeURIComponent(actor), signal))
        ?.did;
  if (typeof did !== 'string' || !blueskyDid.test(did)) return;

  const uri = 'at://' + did + '/app.bsky.feed.post/' + key;
  const result = await api(xrpc + 'app.bsky.feed.getPosts?uris=' + encodeURIComponent(uri), signal);
  const view = result?.posts?.[0];
  if (view?.uri !== uri || view.author?.did !== did || view.record?.$type !== 'app.bsky.feed.post') return;
  const handle = field(view.author.handle, 253);
  if (!handle || (!byDid && handle.toLowerCase() !== actor)) return;

  return {
    author: { name: field(view.author.displayName) || handle, handle },
    text: field(view.record.text, 100000),
    postedAt: field(view.record.createdAt, 64),
  };
}
