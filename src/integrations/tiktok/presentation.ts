import { uiText } from '../../lib/i18n';
import { postAuthor } from '../../lib/post-details';
import { button, icon } from '../../ui/elements';
import type { SitePresentation } from '../presentation/contract';
import { appendPlayer } from '../presentation/player';
import { tiktokPlayer } from './player';

export const tiktok: SitePresentation = {
  card(post) {
    const embed = tiktokPlayer(post.url);
    if (!embed) return;
    return {
      sourceName: 'TikTok',
      afterTitle({ demo, showSample, dialog }) {
        const label = embed.video
          ? uiText('TikTokから動画を読み込む', 'Load video from TikTok')
          : uiText('TikTokから写真を読み込む', 'Load photos from TikTok');
        const open = button(
          label,
          'player-open tiktok-open',
          () => {
            if (demo) return showSample?.();
            const title = uiText('TikTok プレーヤー', 'TikTok player');
            const modal = dialog(title, postAuthor(post), { stack: true });
            modal.box.classList.add('player-dialog', 'tiktok-dialog');
            appendPlayer(modal, 'tiktok', embed, title, uiText('TikTokで開く', 'Open on TikTok'));
          },
          embed.video ? 'play' : 'image',
        );
        open.setAttribute('aria-haspopup', 'dialog');
        open.append(icon('chevron'));
        return open;
      },
    };
  },
};
