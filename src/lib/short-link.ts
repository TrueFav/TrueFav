import { mediaPost, type CaptureService } from './social';

// 保存形式の判定は端末内で完結する。転送先の確認は対応端末が登録したプラグインだけに任せる。
export interface ShortLinkResolver {
  service: CaptureService;
  matches(url: string): boolean;
  resolve(url: string, active: () => boolean): Promise<string | undefined>;
}

// 共有時の追跡情報は送信しない。TikTok内でもプロフィールや任意のページは開かない。
export function tiktokShortRequest(href: string) {
  const path = href.split(/[?#]/, 1)[0];
  if (/^https:\/\/(?:(?:vt|vm)\.tiktok\.com\/|(?:www\.)?tiktok\.com\/t\/)[A-Za-z0-9_-]{1,64}\/?$/.test(path))
    return path;
}

export function originalShortUrl(url: string, value: unknown) {
  if (typeof value !== 'string' || value.length > 8192 || !tiktokShortRequest(value)) return;
  if (mediaPost(url)?.network === 'tiktok' && new URL(value).href === value) return value;
}
