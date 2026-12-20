import { pixivMasterPath } from './pixiv';

const imageBase = 'https://www.phixiv.net/i/';

function validId(id: string) {
  return typeof id === 'string' && /^[1-9]\d{0,9}$/.test(id) && Number(id) <= 0xffff_ffff;
}

// 下位16ビットは1枚目を表す0。ビット演算は32ビットで切れるため乗算を使う。
export function phixivStatusUrl(id: string): string | undefined {
  if (validId(id)) return 'https://www.phixiv.net/api/v1/statuses/' + Number(id) * 65536;
}

function field(value: unknown, key: string): unknown {
  if (value && typeof value === 'object' && !Array.isArray(value) && Object.hasOwn(value, key))
    return (value as Record<string, unknown>)[key];
}

export function phixivStatusImage(id: string, data: unknown): string | undefined {
  if (!validId(id)) return;
  const artwork = field(data, 'id');
  if (artwork !== id && artwork !== Number(id)) return;
  const media = field(data, 'media_attachments');
  if (!Array.isArray(media) || !Object.hasOwn(media, 0)) return;
  const url = field(media[0], 'url');
  if (typeof url !== 'string' || url.length > 512 || !url.startsWith(imageBase)) return;

  // 作品番号と公開日時を照合し、1枚目の縮小画像と完全に一致するURLだけを使う。
  // パスの解決やクエリの削除によって、意図しない候補を許可しない。
  const path = pixivMasterPath(id, 'https://i.pximg.net/' + url.slice(imageBase.length));
  if (path && url === imageBase + path) return url;
}
