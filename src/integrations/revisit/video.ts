import { fillSavedDetails } from '../../lib/repository';
import { mediaPost, youtubeVideoId } from '../../lib/social';
import { videoThumbnailInTab } from '../../lib/tab-metadata';
import { isVideoPage, normalizeVideoThumbnail } from '../../lib/video-thumbnail';
import { youtubeUrls } from '../../lib/youtube';
import type { RevisitStep } from './contract';

export const revisitVideoThumbnail: RevisitStep = ({ url, canonical, signal, readTab }) =>
  fillSavedVideoThumbnail(url, () => readTab((tabId) => videoThumbnailInTab(tabId, url, canonical)), signal);

// 画像の指定を外したカードは空文字になる。未設定のカードだけを対象にする。
// 同じ動画を別のURLで保存したカードにも、それぞれのURLで画像を再検証してから補う。
export async function fillSavedVideoThumbnail(
  pageUrl: string,
  read: () => Promise<string | undefined>,
  signal: AbortSignal,
) {
  if (!isVideoPage(pageUrl)) return;
  const id = youtubeVideoId(pageUrl);
  const urls = id ? youtubeUrls(id) : [mediaPost(pageUrl)?.url ?? pageUrl];
  return fillSavedDetails({
    urls: [pageUrl, ...urls],
    signal,
    needs: (page) =>
      page.pageImage === undefined && !page.hasAttachments && !page.hasFile && isVideoPage(page.url),
    read: async () => normalizeVideoThumbnail(pageUrl, await read()) || undefined,
    apply(page, image) {
      const pageImage = normalizeVideoThumbnail(page.url, image);
      if (pageImage) return { pageImage };
    },
  });
}
