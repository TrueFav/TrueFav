import type RemoteStorage from 'remotestoragejs';
import type { CloudProvider, getCloudSetup } from '../../lib/cloud-auth';
import type { Credentials, StorageInfo } from '../../lib/web-auth';
import { uiText } from '../../lib/i18n';
import { UserError } from '../../lib/user-error';

// Webで再び認証画面を開く必要がある保存先だけが返す。トークンは状態通知に載せない。
export interface WebSession {
  expiresAt?: number;
  needsLogin: boolean;
  rejection?: string;
  accountMismatch: string;
}

// 接続先に固有の動作だけをここで定める。カードの照合、送信確認、同期担当の決定は本体で行う。
export interface CloudAdapter<Id extends CloudProvider = CloudProvider> {
  readonly id: Id;
  readonly origins: readonly string[];
  available(setup: ReturnType<typeof getCloudSetup>, canLogin: boolean): boolean;

  // 拡張はその場で認証し、Web版は画面遷移に使う接続先を返す。
  authorize(address: string): Promise<Credentials>;
  webTarget(address: string): Promise<Id extends 'remotestorage' ? StorageInfo : Id>;
  webSession?(account: Credentials, invalid: boolean): WebSession;
  // 拡張の起動時、利用者に操作を求めずに認証を再試行できる場合のみ。
  retrySilentLogin?(error: unknown): boolean;

  // 認証情報が変わらない場合は同じオブジェクトを返す。
  refresh(account: Credentials, context: { inExtension: boolean; invalid: boolean }): Promise<Credentials>;
  attach(rs: RemoteStorage, account: Credentials, invalidate: () => void): Promise<void>;
  renew?(rs: RemoteStorage, account: Credentials): Promise<void>;
  afterSync?(rs: RemoteStorage, account: Credentials): Credentials;
}

// 古い設定や実装の取り違えで、別の保存先にトークンを渡さない。
export function requireAccount<Id extends CloudProvider>(
  account: Credentials,
  expected: Id,
): asserts account is Credentials & { provider: Id } {
  if (account.provider !== expected) throw unknownProvider();
}

export function unknownProvider() {
  return new UserError(
    uiText(
      '保存先を確認できません。接続を解除してもう一度接続してください。',
      'Unknown provider. Disconnect and reconnect.',
    ),
  );
}

export function requireClient(saved: string, configured: string) {
  if (!configured || saved !== configured)
    throw new UserError(
      uiText(
        '保存先の接続設定が変わりました。接続を解除してもう一度接続してください。',
        'Storage settings changed. Disconnect and reconnect.',
      ),
    );
}

export const NETWORK_TIMEOUT = 20_000;

export function deadline<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new UserError(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
