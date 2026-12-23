import { socialLink, socialOrigins } from './social';
import type { BookmarkDraft } from './types';

// 過去に別の形式で保存した同じ動画を、投稿者の登録時と再訪時に探す。
export function youtubeUrls(id: string) {
  const origin = socialOrigins.youtube;
  return [origin + '/watch?v=' + id, origin + '/shorts/' + id, origin + '/live/' + id];
}

// 入力されたリンクだけを使い、転送先やチャンネルの情報は問い合わせない。
// URL の解釈で ../ やバックスラッシュが消える前に、ホストとパスを限定する。
export function youtubeChannelUrl(input: unknown): string | undefined {
  if (typeof input !== 'string' || input.length > 8192) return;
  const value = input.trim();
  let handle = value;
  if (!value.startsWith('@')) {
    const path = /^https:\/\/(?:(?:www|m)\.)?youtube\.com\/([^?#]+?)(?:[?#].*)?$/i.exec(value)?.[1];
    if (!path) return;
    // Shortsの投稿者名はチャンネル内の /shorts を指す。保存先はチャンネルのトップに統一する。
    const id = /^channel\/(UC[\w-]{22})(?:\/shorts)?\/?$/.exec(path)?.[1];
    if (id) return socialOrigins.youtube + '/channel/' + id;

    const segment = /^(@[^/]+)(?:\/shorts)?\/?$/.exec(path)?.[1];
    if (!segment) return;
    try {
      handle = decodeURIComponent(segment);
    } catch {
      return;
    }
  }

  if (/^@[\p{L}\p{N}][\p{L}\p{N}\p{M}._·-]{0,29}$/u.test(handle) && !/[._·-]$/.test(handle))
    return socialOrigins.youtube + '/' + handle;
}

// 同じ動画の最上位フレームで選んだことを確認する。コメント欄のリンクの可能性も
// あるため、投稿者と断定せず、確認画面に渡す候補だけを作る。
export function youtubeChannelDraft(
  info: { pageUrl?: string; linkUrl?: string; frameId?: number },
  tab: { url?: string; title?: string },
): (BookmarkDraft & { youtubeChannel: string }) | undefined {
  if (info.frameId != null && info.frameId !== 0) return;
  if (!info.linkUrl || !/^https:\/\//i.test(info.linkUrl)) return;
  const youtubeChannel = youtubeChannelUrl(info.linkUrl);
  const url = socialLink(socialOrigins.youtube, info.pageUrl ?? '');
  if (!youtubeChannel || !url || socialLink(socialOrigins.youtube, tab.url ?? '') !== url) return;

  return { url, title: youtubeTabTitle(url, tab), text: '', youtubeChannel };
}

// チャンネルの登録欄を追加する前から、投稿者名に入力できたハンドル。
export function youtubeNameLink(name: string) {
  if (/^@[\p{L}\p{N}._-][\p{L}\p{N}\p{M}._-]{0,29}$/u.test(name)) return socialOrigins.youtube + '/' + name;
}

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
