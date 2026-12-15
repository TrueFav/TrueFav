import { nicoTarget } from '../../content/social-nico';
import type { CaptureAdapter } from '../capture';

export const niconico: CaptureAdapter = {
  target(element) {
    return nicoTarget(element, 'niconico', (_button, label, marker) => {
      if (
        /^(?:(?:この)?動画を)?(?:マイリスト|あとで見る|後で見る)(?:に追加|に登録|へ追加|から削除|追加|登録|済み)?$/.test(
          label,
        ) ||
        /^(?:watch-)?(?:mylist|watch-later)-button$/.test(marker)
      )
        return /(?:あと|後)で見る/.test(label) || /watch-later-button$/.test(marker) ? 'later' : 'bookmark';
    });
  },
};
