import { uiText } from '../../lib/i18n';
import { bookmarkCardTitle, pixivPreviewUrls } from '../../lib/pixiv';
import { pixivArtworkId } from '../../lib/social';
import type { Bookmark } from '../../lib/types';
import { rememberCover, type PreviewLink, type RetainedCovers } from '../../ui/card-preview';
import { demoPixivArt } from '../../ui/demo';
import { button, el } from '../../ui/elements';
import { artworkCovers } from '../artwork';
import type { SitePresentation } from '../presentation/contract';

export const pixiv: SitePresentation = {
  editorHelp: () =>
    uiText(
      '作品名・投稿者名・作品タグ・URLに加えて、手入力したキャプションやメモも検索できます。',
      'Search pixiv titles, creators, tags, URLs, your captions and notes.',
    ),
  card(post) {
    const artwork = pixivArtworkId(post.url);
    const bookmarkLabel = post.pixiv ? uiText('pixiv · ブックマーク', 'pixiv · Bookmark') : undefined;
    if (!artwork) return { bookmarkLabel, originalLabel: uiText('ページを開く', 'Open page') };
    return {
      bookmarkLabel,
      originalLabel: uiText('pixivで見る', 'Open on pixiv'),
      styleCover(images, count) {
        images.classList.add('artwork-cover');
        if (count === 1) images.querySelector('.attached-badge')?.remove();
      },
      sampleImage() {
        const image = el('img', 'pixiv-sample');
        image.alt = bookmarkCardTitle(post);
        image.src = demoPixivArt();
        return image;
      },
      cover({ title, demo, sample, attached, editCover, showSample, previewLink, retained }) {
        if (sample) return pixivSample(title, showSample);
        const choose =
          editCover &&
          (() =>
            button(uiText('サムネイルを選ぶ', 'Choose cover'), 'pixiv-choose-cover', editCover, 'image'));
        if (!demo && !attached && !post.pixiv?.coverCleared)
          return pixivPreview(previewLink, post, artwork, title, choose, retained);
        return choose?.();
      },
    };
  },
};

function pixivPreview(
  previewLink: PreviewLink,
  post: Bookmark,
  artwork: string,
  title: string,
  choose?: () => HTMLElement,
  retained?: RetainedCovers,
) {
  const urls = pixivPreviewUrls(artwork, post.pixiv?.previewUrl);
  const source = post.pixiv?.coverSource ?? post.pageImage;
  const key = JSON.stringify([post.id, post.url, artwork, post.pixiv?.previewUrl, source]);
  const action = choose && { choose };
  const select = action && (() => action.choose());
  const extra = artworkCovers?.preview(artwork, post.url, post.pixiv?.previewUrl, source, select);
  // 許可の変更・オフ・手動再試行では失敗記録も交換される。その場合は古い表紙を引き継がない。
  const previous = retained?.frames.get(key);
  if (choose && previous && previous.session === extra?.failedImages) {
    retained?.frames.delete(key);
    previous.action.choose = choose;
    const img = previous.frame.querySelector('img');
    if (img) img.alt = title;
    if (!previous.help) return previous.frame;
    previous.help.querySelector('.pixiv-choose-cover')?.replaceWith(choose());
    if (!previous.frame.parentNode) return previous.help;
    const pair = document.createDocumentFragment();
    pair.append(previous.frame, previous.help);
    return pair;
  }
  const frame = previewLink(post, title, 'pixiv-preview', urls, select, extra);
  if (action && extra?.failedImages) {
    rememberCover({ key, frame, action, session: extra.failedImages });
  }
  return frame;
}

function pixivSample(title: string, showSample: () => void) {
  const frame = el('button', 'pixiv-preview');
  frame.type = 'button';
  frame.addEventListener('click', showSample);

  const img = el('img');
  img.alt = title;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.src = demoPixivArt();
  frame.append(img);
  return frame;
}
