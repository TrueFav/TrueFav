import { validPixivMasterPath } from '../../lib/pixiv';
import { pixivArtworkId } from '../../lib/pixiv-url';
import { imageBase } from './urls';

// 作品の番号と、共有を許可し検証した1枚目のパスだけを使う。URLは応答時に組み立てる。
export function artworkLink(url: string, path?: string) {
  const id = pixivArtworkId(url);
  if (!id) return;
  return {
    phixivUrl: 'https://www.phixiv.net/artworks/' + id,
    ...(validPixivMasterPath(id, path) && { phixivImageUrl: imageBase + path }),
  };
}
