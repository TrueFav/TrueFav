import { pixivArtworkId } from '../../lib/pixiv-url';

// 公開作品の番号だけを使う。元URLのクエリやフラグメントは外部に渡さない。
export function artworkLink(url: string) {
  const id = pixivArtworkId(url);
  return id ? 'https://www.phixiv.net/artworks/' + id : undefined;
}
