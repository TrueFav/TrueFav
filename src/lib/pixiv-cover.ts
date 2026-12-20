import { pixivMasterPath, pixivPreviewUrls } from './pixiv';

// 作品ページと異なり、phixivの画像配信先には公開日時を含むパスが必要。
// 保存したURLそのものや、クエリ・署名・別作品の情報を転送しない。
export function pixivCoverUrls(id: string, previewUrl: string | undefined, usePhixiv: boolean) {
  const originals = pixivPreviewUrls(id, previewUrl);
  const path = usePhixiv && pixivMasterPath(id, previewUrl);
  return path ? ['https://www.phixiv.net/i/' + path, ...originals] : originals;
}
