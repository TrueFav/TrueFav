import { pixivMasterPath } from '../../lib/pixiv';

// 作品ページと異なり、phixivの画像配信先には公開日時を含むパスが必要。
// 保存したURLそのものや、クエリ・署名・別作品の情報を転送しない。
export const imageBase = 'https://www.phixiv.net/i/';

export function phixivCoverUrl(id: string, previewUrl?: string, coverSource?: string) {
  const path = pixivMasterPath(id, previewUrl) || pixivMasterPath(id, coverSource);
  return path ? imageBase + path : undefined;
}
