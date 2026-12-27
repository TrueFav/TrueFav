import { uiText } from '../lib/i18n';
import { unlockProfile, type Descriptor } from '../lib/profiles';
import { resetPassword } from './password-field';

export const deviceUnlockLabel = () => uiText('端末認証で開く', 'Use device unlock');

export interface DeviceUnlock {
  unlock(descriptor: Descriptor, signal: AbortSignal): Promise<CryptoKey>;
}

// 端末認証は利用者が選んだときだけ渡す。失敗時にもう一方を自動で試さず、
// 入力を消して再試行の案内だけを返す。端末由来のエラーは表示しない。
export async function unlockProfileInput(
  descriptor: Descriptor,
  input: HTMLInputElement,
  signal: AbortSignal,
  device?: DeviceUnlock,
): Promise<{ ok: true; key: CryptoKey } | { ok: false; message: string }> {
  const password = device ? '' : input.value;
  resetPassword(input);
  try {
    signal.throwIfAborted();
    const key = device ? await device.unlock(descriptor, signal) : await unlockProfile(descriptor, password);
    signal.throwIfAborted();
    return { ok: true, key };
  } catch {
    const message = device
      ? uiText(
          '端末認証で開けませんでした。もう一度試すか、パスワードで開いてください。',
          'Device unlock failed. Try again or use your password.',
        )
      : uiText(
          'ロックを解除できません。パスワードを確認してください。',
          'Unable to unlock. Check your password.',
        );
    return { ok: false, message };
  }
}
