import { savePost, saveBookmark } from './repository';
import { changeDaily } from './daily-store';
import { appendQuote } from './quote';
import { request } from './indexed-db';
import { libraryDatabase } from './profile-context';
import { SavedLinkError, savedLinkKey } from './saved-link';
import type { CaptureInput } from './profile-capture';
import type { Favorite, Reviewable } from './types';

// 既存カードは記事本文を取り直した版で上書きせず、保存先で指定だけを変更する。
// 追跡パラメーター付きのURLや、同じ投稿をブックマークとして開いた場合も一つに保つ。
async function savedPage(error: SavedLinkError, url: string) {
  const store = (await libraryDatabase()).transaction('posts').objectStore('posts');
  const old = await request<Favorite | undefined>(store.get(error.id));
  if (!old || old.deletedAt || old.trashedAt || savedLinkKey(old.url) !== savedLinkKey(url)) throw error;
  return old;
}

async function existingForLater(error: SavedLinkError, url: string, preview: boolean): Promise<Reviewable> {
  const old = await savedPage(error, url);
  if (preview) return { ...old, daily: { ...old.daily, later: true }, review: { base: old.updatedAt } };
  return changeDaily(old, { later: true });
}

export async function prepareCapture(input: CaptureInput, preview: boolean): Promise<Reviewable> {
  if (input.kind === 'post') return savePost(input.post, preview);
  const { draft, article, action, source, mode, image, channel } = input;
  // 選択した文章は、保存先で既存のメモを確認してから追記する。記事本文や概要には入れない。
  if (mode === 'quote') {
    const { title, url } = draft;
    try {
      const memo = appendQuote(undefined, draft);
      const card = await saveBookmark(
        { url, title, text: '', memo },
        'new',
        undefined,
        undefined,
        undefined,
        true,
      );
      if (card.review) card.review.quote = true;
      return card;
    } catch (error) {
      if (!(error instanceof SavedLinkError) || error.trashed) throw error;
      const old = await savedPage(error, url);
      const memo = appendQuote(old.memo, draft);
      if (memo === old.memo) throw error;
      return { ...old, memo, review: { base: old.updatedAt, quote: true } };
    }
  }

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
