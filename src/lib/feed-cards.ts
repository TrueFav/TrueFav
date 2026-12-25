import type { FeedItem, FeedSource } from '../integrations/social-feed';
import { createBookmark } from './bookmark';
import { requireMain } from './feed-session';
import { insertIncomingLink } from './incoming-link';
import { socialInfo, socialSource, youtubeVideoId } from './social';
import { safeUrl } from './validation';
import type { Bookmark } from './types';

// 同じ選択順、重複照合、画面を閉じたときの中断をどの取込元でも保証する。
async function saveLinks(
  items: readonly FeedItem[],
  active: () => boolean,
  prepare: (item: FeedItem) => Promise<Bookmark | undefined>,
) {
  requireMain();
  const check = () => {
    requireMain();
    if (!active()) throw Error('Import stopped');
  };
  let added = 0;
  for (const item of [...items].reverse()) {
    if (!active()) break;
    const page = await prepare(item);
    if (page && !(await insertIncomingLink(page, check))) added++;
  }
  return added;
}

export async function saveTakeoutLinks(items: readonly FeedItem[], tags: string[], active: () => boolean) {
  return saveLinks(items, active, async (item) => {
    if (!item.id || youtubeVideoId(item.url) !== item.id) throw Error('Invalid video');
    return createBookmark({ url: item.url, title: 'YouTube · ' + item.id, text: '', tags });
  });
}

export async function saveFeedItems(
  source: FeedSource,
  items: readonly FeedItem[],
  tags: string[],
  active: () => boolean = () => true,
) {
  requireMain();
  // YouTubeのAPI応答は一覧での一時表示に限定。クラウド同期やバックアップに残さない。
  if (source.site === 'youtube') throw Error('Preview only');
  return saveLinks(items, active, async (item) => {
    const url = safeUrl(item.url, true);
    if (!url) return;
    const author = item.author
      ?.slice(0, 300)
      .replace(/[\u0000-\u001f]/g, '')
      .trim();
    const title = (item.title || item.text?.split('\n')[0] || author || socialInfo[source.site].name).slice(
      0,
      160,
    );
    const page = await createBookmark({ url, title, text: item.text?.slice(0, 100000) ?? '', tags });
    const action = source.kind === 'likes' ? 'like' : 'bookmark';
    const info = socialSource(page.url, [action], {
      network: source.site,
      author: author ? { name: author, handle: author } : undefined,
    });
    if (info) page.social = info;
    if (author && !info?.author) page.authorOverride = author;
    return page;
  });
}
