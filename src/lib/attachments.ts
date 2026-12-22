import { UserError } from './user-error';
import { uiText } from './i18n';

// 利用者が添付した画像は、サイトのプレビューとは別に保存する。画像は端末で小さな静止画に変換しておく。
export interface AttachedImage {
  data: string;
  share?: true;
  /** メモ中の埋め込み記法と照合する名前。URLとして開かない。 */
  source?: string;
}

export interface Attachments {
  images: AttachedImage[];
  cover?: number;
}

export const MAX_IMAGES = 4;
export const MAX_EDGE = 1280;
export const MAX_BYTES = 128 * 1024;
export const MAX_AVATAR_EDGE = 192;
export const MAX_AVATAR_BYTES = 32 * 1024;

const webpPrefix = 'data:image/webp;base64,';
export const imageSrc = (image: AttachedImage) => webpPrefix + image.data;

function invalid(): never {
  throw new UserError(
    uiText(
      '添付画像の形式、サイズ、またはサムネイル指定が正しくありません。',
      'Invalid image format, size or cover.',
    ),
  );
}

// バックアップや同期先から取り込むときも、画像データを調べて静止画の WebP だけを受け付ける。
function checkWebP(data: string, maxEdge = MAX_EDGE, maxBytes = MAX_BYTES) {
  if (
    typeof data !== 'string' ||
    data.length > Math.ceil(maxBytes / 3) * 4 ||
    data.length % 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(data)
  )
    invalid();

  const s = atob(data);
  const num = (at: number, n: number) => {
    let v = 0;
    for (let i = n - 1; i >= 0; --i) v = v * 256 + s.charCodeAt(at + i);
    return v;
  };

  if (
    s.length > maxBytes ||
    s.slice(0, 4) !== 'RIFF' ||
    s.slice(8, 12) !== 'WEBP' ||
    num(4, 4) + 8 !== s.length
  )
    invalid();

  const size = (w: number, h: number) => {
    if (!(w > 0 && w <= maxEdge && h > 0 && h <= maxEdge)) invalid();
  };

  // 画像の各部分を順番に読み、縦横の大きさと、画像本体が1枚だけあることを確認する。
  let found = false;
  for (let i = 12; i < s.length; ) {
    const type = s.slice(i, i + 4),
      len = num(i + 4, 4),
      p = i + 8;
    i = p + len + (len % 2);
    if (!(len > 0 && i <= s.length) || found) invalid();

    if (type === 'VP8X' && len === 10 && p === 20 && !(num(p, 1) & 2)) {
      size(num(p + 4, 3) + 1, num(p + 7, 3) + 1);
    } else if (type === 'VP8 ' && len >= 10 && num(p + 3, 3) === 0x2a019d) {
      size(num(p + 6, 2) & 16383, num(p + 8, 2) & 16383);
      found = true;
    } else if (type === 'VP8L' && len >= 5 && num(p, 1) === 0x2f) {
      const bits = num(p + 1, 4);
      size((bits & 16383) + 1, ((bits >>> 14) & 16383) + 1);
      found = true;
    } else if (type !== 'ALPH') invalid();
  }

  if (!found) invalid();
}

// アイコンは添付画像の枚数に含めず、表示用の小さな画像だけを保存する。
export function validateAvatarImage(input: unknown): string {
  if (typeof input !== 'string' || !input.startsWith(webpPrefix)) invalid();
  checkWebP(input.slice(webpPrefix.length), MAX_AVATAR_EDGE, MAX_AVATAR_BYTES);
  return input;
}

export function normalizeAttachments(input: unknown): Attachments | undefined {
  if (input === undefined) return;
  if (!input || typeof input !== 'object') invalid();

  const { images, cover } = input as Attachments;
  if (
    !Array.isArray(images) ||
    images.length > MAX_IMAGES ||
    (cover !== undefined && (!Number.isInteger(cover) || cover < 0 || cover >= images.length))
  )
    invalid();
  if (!images.length) return; // 編集画面で画像をすべて取り除いた場合。

  const clean = images.map((image) => {
    if (!image || (image.share !== undefined && image.share !== true)) invalid();
    checkWebP(image.data);
    const { source } = image;
    if (
      source !== undefined &&
      (typeof source !== 'string' ||
        !source ||
        source.length > 2048 ||
        /^(?:[a-z][a-z0-9+.-]*:|[/\\])|[\\\p{Cc}]/iu.test(source))
    )
      invalid();
    return { data: image.data, ...(image.share && { share: true as const }), ...(source && { source }) };
  });

  return { images: clean, ...(cover !== undefined && { cover }) };
}
