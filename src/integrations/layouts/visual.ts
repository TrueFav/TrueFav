import { layoutText } from './labels';
import type { CardLayout } from './switch';

// 表示項目はカードの種類を問わず選べる。本文だけのメモや読み込みエラーは隠さない。
export const gallery: CardLayout = {
  icon: 'image',
  title: layoutText.gallery,
  visual: true,
};

export const moodboard: CardLayout = {
  icon: 'mosaic',
  title: layoutText.moodboard,
  visual: true,
};
