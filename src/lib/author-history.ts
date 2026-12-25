import { domainTag } from './domain-tags';
import { authorProfile, recordedAuthor, postAvatar } from './post-details';
import { fold } from './query';
import type { Favorite } from './types';

export const AUTHOR_PAGE_SIZE = 20;

// 確認画面に渡すのは、候補を見分けて選ぶための項目だけ。本文やメモは渡さない。
export type AuthorChoice = {
  name: string;
  avatar?: string;
  handle?: string;
  youtubeChannel?: string;
  site: string;
};

function account(item: Favorite, profile?: string) {
  const handle = item.kind === 'post' ? item.author.handle : item.social?.author?.handle;
  if (handle) return handle.replace(/^@/, '');

  // 貼り付けたリンクには、投稿者名と別にアカウントや作者 ID が残っていることがある。
  // カードのプロフィールリンクと同じ基準で確認できたものだけを使う。
  if (!profile) return;
  const id = new URL(profile).pathname.split('/').filter(Boolean).at(-1);
  if (id) return decodeURIComponent(id).replace(/^@/, '');
}

function candidate(item: Favorite, includeChannels: boolean): AuthorChoice | undefined {
  try {
    const name = recordedAuthor(item).trim();
    const avatar = postAvatar(item);
    const profile = authorProfile(item);
    const youtubeChannel =
      includeChannels && item.kind === 'bookmark' && item.youtubeChannel ? profile : undefined;
    if (!name && !avatar && !youtubeChannel) return;

    const site = domainTag(item.url);
    const handle = account(item, profile);
    return {
      name,
      site,
      ...(handle && { handle }),
      ...(avatar && { avatar }),
      ...(youtubeChannel && { youtubeChannel }),
    };
  } catch (error) {
    // 古いカードの URL やパーセント符号化が壊れていても、ほかの候補は表示する。
    if (!(error instanceof TypeError || error instanceof URIError)) throw error;
  }
}

export function authorHistory(
  posts: Favorite[],
  query: string,
  excludeId?: string,
  offset = 0,
  includeChannels = false,
): AuthorChoice[] {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset >= posts.length) return [];

  const terms = fold(query).split(/\s+/).filter(Boolean);
  const choices: AuthorChoice[] = [];
  const seen = new Map<string, Set<string | undefined>>();
  let skipped = 0;

  // 編集中のカードとゴミ箱は除き、元の一覧の並びを変えずに最近の編集から探す。
  const active = posts.filter(
    (item) => item.id !== excludeId && !item.deletedAt && !item.trashedAt && !item.purged,
  );
  active.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  for (const item of active) {
    const choice = candidate(item, includeChannels);
    if (!choice) continue;

    const { name, avatar, site, handle, youtubeChannel } = choice;
    const search = fold([name, youtubeChannel || (handle ? '@' + handle : ''), site].join(' '));
    if (!terms.every((term) => search.includes(term))) continue;

    // 同名の別アカウントや、以前使っていた別のアイコンは選べるように残す。
    const key = JSON.stringify([site, youtubeChannel ?? handle?.toLowerCase(), name]);
    const avatars = seen.get(key);
    if (avatars && (!avatar || avatars.has(avatar))) continue;
    if (avatars) avatars.add(avatar);
    else seen.set(key, new Set([avatar]));

    // 先にカードを区切ると、同じ投稿者が次のページにも出てしまう。
    // 検索と重複の整理を済ませた候補だけを数える。
    if (skipped < offset) {
      skipped++;
      continue;
    }

    choices.push(choice);
    if (choices.length === AUTHOR_PAGE_SIZE) break;
  }
  return choices;
}
