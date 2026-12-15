import { uiText } from '../../lib/i18n';
import type { CardLayout } from './switch';

// 登録名 compact と src/ui/styles/compact.css の data-layout をそろえる。
export const compact: CardLayout = {
  icon: 'menu',
  title: () => uiText('コンパクト表示', 'Compact list'),
};
