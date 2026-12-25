// 明示的な保存と再訪補完で共用する、開いているページの読み取り。ここでは書き込まない。
import { isSeigaPage, normalizeSeigaThumbnail } from '../integrations/niconico/thumbnail';
import { readPageMetadata } from './bookmark';
import { isManualOnlyUrl } from './domain-tags';
import { webext } from './extension';
import { pixivWorkFromPage, readPixivWork } from './pixiv';
import { firstPublication } from './publication';
import { clipPost, socialLink, socialOrigins, type SocialNetwork } from './social';
import { isVideoPage, normalizeVideoThumbnail, readVideoThumbnail } from './video-thumbnail';

// executeScript の func はページ側で単独実行される。必要な値は args で渡す。
export async function pixivInTab(tabId: number, url: string, documentId?: string) {
  const work = socialLink(socialOrigins.pixiv, url);
  if (!work) return;

  try {
    const [frame] = await webext().scripting.executeScript({
      target: { tabId, ...(documentId ? { documentIds: [documentId] } : {}) },
      func: readPixivWork,
      args: [work],
    });
    return pixivWorkFromPage(work, frame?.result);
  } catch {
    /* タブが閉じてもリンクは保存できる。 */
  }
}

// 開いている動画ページの共有用画像だけを使う。関連動画の保存や、別動画への
// 移動直後に古いメタタグが残っていても、保存対象のIDに一致しなければ採用しない。
export async function videoThumbnailInTab(
  tabId: number,
  pageUrl: string,
  savedUrl: string,
  documentId?: string,
) {
  if (!isVideoPage(pageUrl) || !isVideoPage(savedUrl)) return;
  try {
    const [frame] = await webext().scripting.executeScript({
      target: { tabId, ...(documentId ? { documentIds: [documentId] } : {}) },
      func: readVideoThumbnail,
      args: [pageUrl],
    });
    const src = normalizeVideoThumbnail(pageUrl, frame?.result);
    if (src) return normalizeVideoThumbnail(savedUrl, src);
  } catch {
    // 画像が取得できない場合も保存やほかの補完は続ける。
  }
}

// 投稿日時とニコニコの投稿者・静画の画像候補をまとめて取得する。作品タグは保存時だけ読み取る。
// 一覧ページや移動先の情報が混ざらないよう、取得後に投稿の URL を照合する。
export async function postInfoInTab(
  tabId: number,
  expected: string,
  { documentId, network, revisit }: { documentId?: string; network?: SocialNetwork; revisit?: boolean } = {},
) {
  if (isManualOnlyUrl(expected)) return;

  try {
    const seiga = isSeigaPage(expected);
    const [frame] = await webext().scripting.executeScript({
      target: { tabId, ...(documentId ? { documentIds: [documentId] } : {}) },
      func: readPageMetadata,
      args: [null, true, !revisit, true, seiga],
    });

    const page = frame?.result;
    if (!page) return;
    if (
      page.url !== expected &&
      socialLink(new URL(expected).origin, page.url, network) !== expected &&
      clipPost(page.url)?.url !== expected
    )
      return;

    let pageImage: string | undefined;
    if (seiga && Array.isArray(page.seigaThumbnails)) {
      for (const candidate of page.seigaThumbnails) {
        const image = normalizeSeigaThumbnail(page.url, candidate);
        if (image) pageImage = normalizeSeigaThumbnail(expected, image);
        if (pageImage) break;
      }
    }

    return {
      postedAt: firstPublication(page.publicationDates),
      nicoTags: page.nicoTags,
      nicoAuthor: page.nicoAuthor,
      ...(pageImage && { pageImage }),
    };
  } catch {
    /* タブを読み取れなくてもリンクは保持する。 */
  }
}
