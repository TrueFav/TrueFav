import { nicoTarget } from '../../content/social-nico';
import type { CaptureAdapter } from '../capture';

export const niconico: CaptureAdapter = {
  target(element) {
    return nicoTarget(element, 'niconico', (_button, label, marker) => {
      if (
        /^(?:(?:この)?動画を)?(?:マイリスト|あとで見る|後で見る)(?:(?:に|へ)?(?:追加|登録)(?:する|済み)?|から削除|済み)?$/.test(
          label,
        ) ||
        /^(?:watch-)?(?:mylist|watch-later)-(?:button|btn)$/.test(marker)
      )
        return /(?:あと|後)で見る/.test(label) || marker.includes('watch-later') ? 'later' : 'bookmark';
    });
  },
};
