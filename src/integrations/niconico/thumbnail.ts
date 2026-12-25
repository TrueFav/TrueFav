import { mediaPost } from '../../lib/social';
import { normalizeVideoThumbnail } from '../../lib/video-thumbnail';

export function nicoTarget(page: string) {
  if (!/^https:\/\//i.test(page) || /[\\\p{Cc}]/u.test(page)) return;
  const post = mediaPost(page);
  if (post?.network !== 'niconico' && post?.network !== 'seiga') return;
  const id = post.url.slice(post.url.lastIndexOf('/') + 1);
  // クエリや短縮URLの付加情報は通信先に渡さない。元のパスが別のページなら除く。
  const path = page.split(/[?#]/, 1)[0].split('/').slice(3).join('/');
  if (path !== new URL(page).pathname.slice(1)) return;
  return { network: post.network, id, url: post.url };
}

export function isSeigaPage(page: string) {
  return nicoTarget(page)?.network === 'seiga';
}

export function normalizeSeigaThumbnail(page: string, value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const target = nicoTarget(page);
  if (target?.network !== 'seiga') return;
  if (value === '') return '';
  const match = /^https:\/\/lohas\.nicoseiga\.jp\/thumb\/([1-9]\d{0,19})[iq]$/.exec(value);
  if (match && 'im' + match[1] === target.id) return value;
}

type Target = NonNullable<ReturnType<typeof nicoTarget>>;

// 公開XMLの作品IDと画像パスの両方を照合する。説明欄や関連作品にあるURLは使わない。
export function nicoVideoImage(target: Target, xml: unknown) {
  if (target.network !== 'niconico' || typeof xml !== 'string' || !xml || xml.length > 256 * 1024) return;
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(xml)) return;
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const root = doc.documentElement;
  if (root.tagName !== 'nicovideo_thumb_response' || root.getAttribute('status') !== 'ok') return;
  const entries = root.querySelectorAll(':scope > thumb');
  if (entries.length !== 1) return;
  const field = (name: string) => {
    const fields = entries[0].querySelectorAll(':scope > ' + name);
    if (fields.length === 1 && !fields[0].childElementCount) return fields[0].textContent?.trim();
  };
  if (field('video_id') !== target.id) return;
  return normalizeVideoThumbnail(target.url, field('thumbnail_url')) || undefined;
}

// 動画には作品番号から求められない配信用の番号がある。静画は公式の縮小画像だけを使う。
export const nicoThumbnails = {
  target: nicoTarget,
  async resolve(target: Target, read: (id: string) => Promise<unknown>) {
    if (target.network === 'seiga')
      return normalizeSeigaThumbnail(
        target.url,
        'https://lohas.nicoseiga.jp/thumb/' + target.id.slice(2) + 'i',
      );
    return nicoVideoImage(target, await read(target.id));
  },
};
