import { exampleFormat } from '../../lib/example-site';
import type { CaptureAdapter } from '../capture';

// ひな形は通常の配布版には登録しない。テスト専用の架空のサービスで動かせる。
// 1投稿の詳細ページに対象ボタンがあり、選択状態が aria-pressed に入る例。
export const example: CaptureAdapter = {
  target(element) {
    const button = element.closest('main > article > button:is([data-favorite],[data-save]):not(:disabled)');
    const url = exampleFormat.canonical(new URL(element.ownerDocument.location.href));
    if (!url || !button || !button.matches('[aria-pressed="false"],[aria-pressed="true"]')) return;

    return {
      element: button,
      url,
      action: button.hasAttribute('data-favorite') ? 'like' : 'bookmark',
      active: () => button.getAttribute('aria-pressed') === 'true',
    };
  },
};
