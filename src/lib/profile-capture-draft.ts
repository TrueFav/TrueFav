import { savePost, saveBookmark } from './repository';
import type { CaptureInput } from './profile-capture';
import type { Reviewable } from './types';

export async function prepareCapture(input: CaptureInput, preview: boolean): Promise<Reviewable> {
  if (input.kind === 'post') return savePost(input.post, preview);
  const { draft, article, action, source, mode, image, channel } = input;
  const card = await saveBookmark(draft, mode, preview ? undefined : article, action, source, preview);
  if (card.review) {
    if (image && card.pageImage === undefined && !card.attachments?.images.length)
      card.review.pageImageCandidate = image;
    if (article) card.review.article = { text: article.text, truncated: article.truncated };
    if (channel) card.review.youtubeChannel = channel;
  }
  return card;
}
