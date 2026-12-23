import { isManualOnlyUrl } from '../../lib/domain-tags';
import { publicationDate } from '../../lib/publication';
import { fillSavedDetails } from '../../lib/repository';
import type { SocialNetwork } from '../../lib/social';
import { postInfoInTab } from '../../lib/tab-metadata';
import { normalizePost } from '../../lib/validation';
import type { PublicPost } from '../public-api';
import type { RevisitStep } from './contract';

export const revisitSocialPost: RevisitStep = ({ canonical, network, signal, readPublicPost }) =>
  fillSavedSocialPost(canonical, readPublicPost, signal, network);

// リンクしか取れなかった投稿だけを補う。手動で消した本文は戻さない。
export function fillSavedSocialPost(
  url: string,
  read: () => Promise<PublicPost | undefined>,
  signal: AbortSignal,
  network: SocialNetwork = 'misskey',
) {
  return fillSavedDetails({
    urls: [url],
    signal,
    needs: (page) =>
      page.social?.network === network && !page.social.author && !page.hasText && !page.textEdited,
    read,
    apply(page, post) {
      const updated = normalizePost({
        ...page,
        social: { ...page.social, author: post.author },
        postedAt: page.postedAtCleared ? undefined : page.postedAt || post.postedAt,
        text: post.text,
      });
      if (updated.kind !== 'bookmark' || !updated.social?.author) return;
      const { text, social, postedAt } = updated;
      return { text, social, ...(postedAt && { postedAt }) };
    },
  });
}

export const revisitPublication: RevisitStep = ({ url, canonical, network, signal, readTab }) =>
  fillSavedPublication(
    [url, canonical],
    async () =>
      (await readTab((tabId) => postInfoInTab(tabId, canonical, { network, revisit: true })))?.postedAt,
    signal,
  );

export async function fillSavedPublication(
  urls: string[],
  read: () => Promise<string | undefined>,
  signal: AbortSignal,
) {
  if (urls.some(isManualOnlyUrl)) return;
  return fillSavedDetails({
    urls,
    signal,
    needs: (page) => !page.postedAt && !page.postedAtCleared,
    read: async () => publicationDate(await read()),
    apply: (_page, postedAt) => ({ postedAt }),
  });
}
