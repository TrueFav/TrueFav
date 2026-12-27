import { compact } from './compact';
import { gallery, moodboard } from './visual';
import type { LayoutList } from './switch';

// 標準のカード表示は常に使える。追加する表示形式をボタンの順に並べる。
// 空にすると切り替え欄も消える。追加・取り外しの手順は docs/layouts.md を参照。
export const cardLayouts: LayoutList = { compact, gallery, moodboard };
