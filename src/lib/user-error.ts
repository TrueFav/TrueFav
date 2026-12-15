import { uiText } from './i18n';

// 利用者に伝えるために書いた文だけを画面に出す。
// ブラウザや外部サービスの例外には、URL や読み込んだデータが含まれることがある。
export class UserError extends Error {}

export function userErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return uiText(
      '保存できませんでした。空き容量を確認してください。',
      'Couldn’t save. Check the available storage space.',
    );
  }
  return error instanceof UserError && error.message ? error.message : fallback;
}
