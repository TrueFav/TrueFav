import { nicoTarget } from '../../content/social-nico';
import type { CaptureAdapter } from '../capture';

export const seiga: CaptureAdapter = {
  target(element) {
    return nicoTarget(element, 'seiga', (button, label, marker) => {
      if (
        /^(?:このイラストを)?クリップ(?:する|済み|に追加(?:する|済み)?|から削除|を解除|を編集)?$/.test(
          label,
        ) ||
        /^(?:illust-)?clip-(?:button|btn)$/.test(marker) ||
        button.matches('.clip_button,.clip_btn,.clip-button,#clip_button,[data-clip]')
      )
        return 'bookmark';
    });
  },
};
