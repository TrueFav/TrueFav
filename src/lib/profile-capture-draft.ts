import { savePost, saveBookmark } from './repository';
import { changeDaily } from './daily-store';
import { request } from './indexed-db';
import { libraryDatabase } from './profile-context';
import { SavedLinkError, savedLinkKey } from './saved-link';
import type { CaptureInput } from './profile-capture';
import type { Favorite, Reviewable } from './types';

// 既存カードは記事本文を取り直した版で上書きせず、保存先で指定だけを変更する。
// 追跡パラメーター付きのURLや、同じ投稿をブックマークとして開いた場合も一つに保つ。
async function existingForLater(error: SavedLinkError, url: string, preview: boolean): Promise<Reviewable> {
  const store = (await libraryDatabase()).transaction('posts').objectStore('posts');
  const old = await request<Favorite | undefined>(store.get(error.id));
  if (!old || old.deletedAt || old.trashedAt || savedLinkKey(old.url) !== savedLinkKey(url)) throw error;
  if (preview) return { ...old, daily: { ...old.daily, later: true }, review: { base: old.updatedAt } };
  return changeDaily(old, { later: true });
}

export async function prepareCapture(input: CaptureInput, preview: boolean): Promise<Reviewable> {
  if (input.kind === 'post') return savePost(input.post, preview);
  const { draft, article, action, source, mode, image, channel } = input;
  let card;
  try {
    card = await saveBookmark(draft, mode, preview ? undefined : article, action, source, preview);
  } catch (error) {
    if (mode !== 'later' || !(error instanceof SavedLinkError) || error.trashed) throw error;
    return existingForLater(error, draft.url, preview);
  }
  if (card.review) {
    if (image && card.pageImage === undefined && !card.attachments?.images.length)
      card.review.pageImageCandidate = image;
    if (article) card.review.article = { text: article.text, truncated: article.truncated };
    if (channel) card.review.youtubeChannel = channel;
  }
  return card;
}
