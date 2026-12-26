import { socialOrigins, youtubeVideoId } from '../../lib/social';
import { validEmbedUrl, type EmbedTarget } from '../embeds/contract';

export function youtubeEmbed(href: string): EmbedTarget | undefined {
  if (!validEmbedUrl(href)) return;
  const id = youtubeVideoId(
    href.replace(/^https:\/\/(?:www\.)?youtube-nocookie\.com\/embed\//i, socialOrigins.youtube + '/embed/'),
  );
  if (!id) return;

  // 再生リスト・共有パラメーターは引き継がず、特定した動画だけを表示する。
  return {
    network: 'youtube',
    url: socialOrigins.youtube + '/watch?v=' + id,
    mode: 'frame',
    src: 'https://www.youtube-nocookie.com/embed/' + id,
    video: true,
  };
}
