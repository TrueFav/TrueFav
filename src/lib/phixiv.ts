import { pixivArtworkId } from './pixiv-url';

// MCPの返答時だけ作品番号から作る。元のURLの検索条件やフラグメントは外部に渡さない。
export function phixivLink(url: string | undefined, enabled: boolean | undefined): { phixivUrl?: string } {
  if (enabled !== true || typeof url !== 'string') return {};
  const id = pixivArtworkId(url);
  return id ? { phixivUrl: 'https://www.phixiv.net/artworks/' + id } : {};
}
