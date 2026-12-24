import { uiText } from '../lib/i18n';
import { iconButton } from './elements';

// メインと追加プロファイルで操作を揃え、書き込みは各一覧を開いている環境に任せる。
export function panelPin(title: string, pinned: boolean, change: (enabled: boolean) => Promise<void>) {
  const pin = iconButton(
    pinned
      ? uiText('「{0}」のピン留めを解除', 'Unpin “{0}”', title)
      : uiText('「{0}」をピン留め', 'Pin “{0}”', title),
    'pin',
    async () => {
      if (pin.disabled) return;
      pin.disabled = true;
      try {
        await change(!pinned);
      } finally {
        pin.disabled = false;
      }
    },
  );
  pin.classList.add('pin-link');
  pin.setAttribute('aria-pressed', String(pinned));
  return pin;
}
