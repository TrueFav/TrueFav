import { publicationDate } from '../../lib/publication';
import { fillSavedDetails } from '../../lib/repository';
import type { RevisitCard } from '../../lib/revisit-card';
import { mediaPost } from '../../lib/social';
import { postInfoInTab } from '../../lib/tab-metadata';
import type { Bookmark } from '../../lib/types';
import { normalizeNicoAuthor } from '../../lib/validation';
import type { RevisitStep } from '../revisit/contract';

export const revisitNico: RevisitStep = ({ url, canonical, network, signal, readTab }) =>
  fillSavedNico(
    url,
    () => readTab((tabId) => postInfoInTab(tabId, canonical, { network, revisit: true })),
    signal,
  );

// 投稿日と作者は一緒に取得する。手動で消した項目は空のままにして、作品タグは明示的な保存時だけ更新する。
export async function fillSavedNico(
  url: string,
  read: () => Promise<Pick<Bookmark, 'postedAt' | 'nicoAuthor'> | undefined>,
  signal: AbortSignal,
) {
  const work = mediaPost(url);
  if (!work || (work.network !== 'niconico' && work.network !== 'seiga')) return;

  const needsAuthor = (p: RevisitCard) => !p.authorCleared && !p.nicoAuthor?.id;
  const needsDate = (p: RevisitCard) => !p.postedAt && !p.postedAtCleared;

  return fillSavedDetails({
    urls: [url, work.url],
    signal,
    needs: (p) => needsAuthor(p) || needsDate(p),
    read,
    apply(page, info) {
      const author = needsAuthor(page) && normalizeNicoAuthor(page.url, info.nicoAuthor);
      const date = needsDate(page) && publicationDate(info.postedAt);
      const addAuthor = author && (!page.nicoAuthor || (author.id && author.name === page.nicoAuthor.name));
      if (!date && !addAuthor) return;
      return { ...(date && { postedAt: date }), ...(addAuthor && { nicoAuthor: author }) };
    },
  });
}
