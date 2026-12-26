import { publicationDate } from '../../lib/publication';
import { blueskyDid, blueskyPost } from '../../lib/social';
import { api, field, type PublicPost } from '../public-api';

const xrpc = 'https://public.api.bsky.app/xrpc/';

// 取り消し済みか期限切れと確認できるまで、非ログイン時の表示を控える指定を尊重する。
export function hiddenFromVisitors(labels: unknown): boolean {
  if (!Array.isArray(labels)) return false;
  return labels.some((label) => {
    if (label?.val !== '!no-unauthenticated' || label.neg === true) return false;
    const expires = publicationDate(label.exp);
    return !expires?.endsWith('Z') || Date.parse(expires) > Date.now();
  });
}

// blueskyPost で検証済みのハンドルだけを問い合わせる。埋め込みには投稿本文の取得は不要。
export async function resolveBlueskyDid(actor: string, signal: AbortSignal): Promise<string | undefined> {
  if (blueskyDid.test(actor)) return actor;
  const result = await api(
    xrpc + 'com.atproto.identity.resolveHandle?handle=' + encodeURIComponent(actor),
    signal,
  );
  const did = result?.did;
  if (!signal.aborted && typeof did === 'string' && did.length <= 253 && blueskyDid.test(did)) return did;
}

export async function readBluesky(url: URL, signal: AbortSignal): Promise<PublicPost | undefined> {
  const post = blueskyPost(url.pathname);
  if (!post) return;
  const { actor, key } = post;
  const did = await resolveBlueskyDid(actor, signal);
  if (!did) return;

  const uri = 'at://' + did + '/app.bsky.feed.post/' + key;
  const result = await api(xrpc + 'app.bsky.feed.getPosts?uris=' + encodeURIComponent(uri), signal);
  const view = result?.posts?.[0];
  if (view?.uri !== uri || view.author?.did !== did || view.record?.$type !== 'app.bsky.feed.post') return;
  if (hiddenFromVisitors(view.author.labels) || hiddenFromVisitors(view.labels)) return;

  const handle = field(view.author.handle, 253);
  if (!handle || (actor !== did && handle.toLowerCase() !== actor)) return;

  return {
    author: { name: field(view.author.displayName) || handle, handle },
    text: field(view.record.text, 100000),
    postedAt: field(view.record.createdAt, 64),
  };
}
