import { uiText } from '../../lib/i18n';
import { socialName } from '../../lib/social';
import { savedPageThumbnail } from '../../lib/page-thumbnail';
import { isVideoPage } from '../../lib/video-thumbnail';
import { isSeigaPage } from '../niconico/thumbnail';
import type { SitePresentation } from './contract';

function media(network: 'youtube' | 'niconico' | 'seiga'): SitePresentation {
  return {
    card(post) {
      if (network === 'seiga' ? !isSeigaPage(post.url) : !isVideoPage(post.url)) return;
      const source = socialName(network);
      return {
        originalLabel: source + uiText('で見る', ' · Open'),
        cover({ demo, attached, title, previewLink }) {
          if (demo || attached || !post.pageImage) return;
          // 保存済みのURLだけを再検査する。取得失敗時も別の画像を推測しない。
          const src = savedPageThumbnail(post);
          if (!src) return;
          const frame = previewLink(post, source + ' · ' + title, 'page-image-preview', [src]);
          if (network !== 'seiga') frame.classList.add('video-thumbnail');
          return frame;
        },
      };
    },
  };
}

const editorHelp = () =>
  uiText(
    'ニコニコで付けられたタグも検索できます。タイトルや説明、メモと組み合わせて探せます。',
    'Search Niconico tags alongside the title, description and notes.',
  );
export const youtube = media('youtube');
export const niconico: SitePresentation = { ...media('niconico'), editorHelp };
export const seiga: SitePresentation = { ...media('seiga'), editorHelp };
