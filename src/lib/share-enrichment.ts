import { feedPreferences } from './feed-preferences';
import { bookmarkId } from './bookmark';
import { originalShortUrl, type ShortLinkResolver } from './short-link';
import { existingIncomingLink } from './incoming-link';
import { publicationDate } from './publication';
import { captureServiceForUrl, socialLink, socialOrigins } from './social';
import { hasPublicReader, readPublicPost } from './social-api';
import type { Bookmark } from './types';
import { normalizeAuthorName } from './validation';

// 本人が選んだタグが優先。自動のタグで上限を超えても、元の共有は失敗させない。
function withTags(page: Bookmark, extra?: string[]) {
  if (!extra?.length) return page;
  const tags = [...new Set([...page.tags, ...extra])].slice(0, 32);
  return { ...page, tags };
}

export async function enrichSharedLink(
  page: Bookmark,
  check: () => void,
  allowLookup: () => boolean,
  links?: ShortLinkResolver,
): Promise<Bookmark> {
  const service = captureServiceForUrl(page.url);
  if (!service) return page;
  const preferences = await feedPreferences().catch(() => undefined);
  const tagged = withTags(page, preferences?.tags[service]);
  if (links?.service === service && links.matches(page.url)) {
    if (!allowLookup() || (await existingIncomingLink(page, check))) return tagged;

    // 共有時に案内した転送先確認だけを行う。本文や投稿者の取得設定とは独立。
    const active = () => {
      check();
      return allowLookup();
    };
    const url = await links.resolve(page.url, active).catch(() => undefined);
    if (!url || !originalShortUrl(url, page.url) || !active()) return tagged;
    return {
      ...tagged,
      url,
      id: await bookmarkId(url),
      title: page.title === new URL(page.url).hostname ? new URL(url).hostname : page.title,
      originalShortUrl: page.url,
    };
  }
  if (!preferences?.lookup || !allowLookup() || service === 'x' || !hasPublicReader(service)) return tagged;

  // 分類用の別名や未知のサーバーへは通信しない。クエリ・断片・メモ・画像はAPIに渡さない。
  const canonical = socialLink(socialOrigins[service], page.url, service);
  if (!canonical || (await existingIncomingLink(page, check))) return tagged;
  if (!(await feedPreferences().catch(() => undefined))?.lookup || !allowLookup()) return tagged;
  check();
  const post = await readPublicPost(canonical, service);
  if (!post || !hasPublicReader(service)) return tagged;
  const latest = await feedPreferences().catch(() => undefined);
  const result = withTags(page, latest?.tags[service]);
  if (!latest?.lookup || !allowLookup()) return result;

  // SNS上の「いいね」や「保存」を行ったという記録は作らず、空欄だけを補う。
  const postedAt = publicationDate(post.postedAt);
  try {
    const author = normalizeAuthorName(post.author.name);
    return {
      ...result,
      ...(!page.text && !page.textEdited && post.text && !post.text.includes('\0') && { text: post.text }),
      ...(author && page.authorOverride === undefined && { authorOverride: author }),
      ...(postedAt && !page.postedAt && !page.postedAtCleared && { postedAt }),
    };
  } catch {
    return result;
  }
}
