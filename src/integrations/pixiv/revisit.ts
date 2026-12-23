import {
  canRefreshPixivPreview,
  normalizePixivWork,
  preferredPixivPreview,
  type PixivWork,
} from '../../lib/pixiv';
import { fillSavedDetails } from '../../lib/repository';
import { socialLink, socialOrigins } from '../../lib/social';
import { pixivInTab } from '../../lib/tab-metadata';
import type { RevisitCard } from '../../lib/revisit-card';
import type { RevisitStep } from '../revisit/contract';

export const revisitPixiv: RevisitStep = ({ url, signal, readTab }) =>
  fillSavedPixiv(
    url,
    async (workUrl) => {
      const read = () => readTab((tabId) => pixivInTab(tabId, workUrl));
      const work = await read();
      const needsImage =
        workUrl.includes('/artworks/') && !work?.previewUrl?.startsWith('https://i.pximg.net/img-master/');
      if (work?.authorId && !needsImage) return work;

      // 作者欄や作品画像が遅れて表示されることがある。再訪時だけ同じ作品をもう一度確認する。
      if (signal.aborted) return;
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const later = await read();
      if (!later) return;
      return {
        ...(work?.authorId && !later.authorId ? work : later),
        previewUrl: preferredPixivPreview(work?.previewUrl, later.previewUrl),
        coverSource: preferredPixivPreview(work?.coverSource, later.coverSource),
      };
    },
    signal,
  );

// 作品情報は不足分だけを補う。プレビューは同じ作品の新しいURLがあれば更新する。
function applyWork(page: RevisitCard, work: PixivWork) {
  const refresh = canRefreshPixivPreview(page, page.hasAttachments);
  const merged = normalizePixivWork(page.url, {
    ...work,
    ...page.pixiv,
    previewUrl: refresh
      ? preferredPixivPreview(page.pixiv?.previewUrl, work.previewUrl)
      : page.pixiv?.previewUrl,
    coverSource: refresh
      ? preferredPixivPreview(page.pixiv?.coverSource, work.coverSource)
      : page.pixiv?.coverSource,
    coverCleared: page.pixiv?.coverCleared,
  });
  if (merged && page.pixiv?.author && !page.pixiv.authorId && page.pixiv.author !== work.author)
    delete merged.authorId;
  if (JSON.stringify(page.pixiv) === JSON.stringify(merged)) return;
  const title = page.usesDefaultTitle && merged?.title;
  return { ...(title && { title }), pixiv: merged };
}

export async function fillSavedPixiv(
  url: string,
  read: (canonical: string) => Promise<PixivWork | undefined>,
  signal?: AbortSignal,
) {
  const canonical = socialLink(socialOrigins.pixiv, url);
  if (!canonical) return;
  return fillSavedDetails({
    urls: [url, canonical],
    signal,
    needs: (page) =>
      canRefreshPixivPreview(page, page.hasAttachments) ||
      !(page.pixiv?.title && page.pixiv.tags?.length && (page.pixiv.authorId || page.authorCleared)),
    read: async () => normalizePixivWork(canonical, await read(canonical)),
    apply: applyWork,
  });
}
