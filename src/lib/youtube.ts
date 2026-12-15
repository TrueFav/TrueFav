import { socialLink, socialOrigins } from './social';
import type { BookmarkDraft } from './types';

// クリック後にタブが別の動画に移ることがある。
// 保存対象と同じ動画が開かれている場合だけ、タブのタイトルを使う。
export function youtubeTabTitle(url: string, tab?: { url?: string; title?: string }): string {
  if (!tab?.url || socialLink(socialOrigins.youtube, tab.url) !== url) return '';

  const title = (tab.title ?? '')
    .trim()
    .replace(/^\(\d{1,3}\+?\)\s+/, '')
    .replace(/\s+-\s+YouTube$/i, '')
    .trim();
  return /^YouTube$/i.test(title) ? '' : title.slice(0, 2048);
}

// 説明に追加するのは、利用者がこの動画で選んだ文章だけ。
// 再生位置や再生リスト、ショートやライブの URL の違いは動画 ID で照合する。
export function youtubeDescriptionDraft(
  info: { pageUrl?: string; selectionText?: string; frameId?: number },
  tab: { url?: string; title?: string },
): BookmarkDraft | undefined {
  if (info.frameId != null && info.frameId !== 0) return;

  const text = info.selectionText?.trim();
  const url = socialLink(socialOrigins.youtube, info.pageUrl ?? '');
  if (!text || !url || socialLink(socialOrigins.youtube, tab.url ?? '') !== url) return;

  return { url, title: youtubeTabTitle(url, tab), text };
}
