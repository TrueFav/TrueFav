import { authorProfile, postAuthor } from './post-details';
import { socialOrigins } from './social';
import type { Favorite, Query } from './types';

type Author = NonNullable<Query['author']>;

// 一覧のカードは編集時に置き換わる。絞り込み後の文字入力で全URLを再解析しない。
const keys = new WeakMap<Favorite, string | null>();

function authorKey(item: Favorite): string | null {
  const cached = keys.get(item);
  if (cached !== undefined) return cached;
  let profile: string | undefined;
  try {
    if (item.kind !== 'bookmark' || !item.file) profile = authorProfile(item);
  } catch (error) {
    // 古いカードに壊れたURLがあっても、ほかの投稿者の検索を続ける。
    if (!(error instanceof TypeError || error instanceof URIError)) throw error;
  }
  // 同名でもサイトやアカウントが違えば別人。YouTubeのチャンネルIDは大小文字を区別する。
  const key = profile?.startsWith(socialOrigins.youtube + '/channel/')
    ? profile
    : (profile?.toLowerCase() ?? null);
  keys.set(item, key);
  return key;
}

export function authorFilter(item: Favorite): Author | undefined {
  const key = authorKey(item);
  if (!key) return;
  if (item.kind === 'bookmark' && item.authorOverride === '' && key.startsWith('https://x.com/')) return;
  const label = postAuthor(item).trim() || key.split('/').filter(Boolean).at(-1)!;
  return { key, label };
}

export function matchesAuthor(item: Favorite, author: Author): boolean {
  return authorKey(item) === author.key;
}
