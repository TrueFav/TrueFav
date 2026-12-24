import type RemoteStorage from 'remotestoragejs';
import { cloudAdapter, isRegisteredProvider } from '../integrations/cloud';
import { requireAccount } from '../integrations/cloud/adapter';
import { articleDigest } from './article-search';
import { assertCloudConfigured, sameCloudAccount } from './cloud-auth';
import { webext } from './extension';
import { uiText } from './i18n';
import { commitWrites } from './indexed-db';
import { CARD_VERSIONS_KEY, LAST_SYNC_KEY, getMeta, metaTransaction, setMeta } from './repository';
import type { SyncState } from './sync-progress';
import { SYNC_SUMMARY_KEY } from './sync-changes';
import { UserError } from './user-error';
import type { Credentials, WebLogin } from './web-auth';

export const CREDENTIALS_KEY = 'truefav:sync-credentials';
export function articleAccount(account: Credentials) {
  const scope = [
    account.provider,
    account.address,
    account.provider === 'remotestorage' ? account.href : account.clientId,
  ];
  return articleDigest(JSON.stringify(scope), false);
}
export async function activeSyncAccount(sync: SyncState) {
  if (sync.status !== 'connected' || !sync.provider || !sync.lastSynced) return;
  const credentials = await getMeta<Credentials>(CREDENTIALS_KEY);
  if (credentials?.provider === sync.provider && credentials.address === sync.address)
    return articleAccount(credentials);
}
// 引き継ぎ画面では同期を起動しない。設定済みのサービス名だけを返す。
export async function savedSyncProvider() {
  const credentials = await getMeta<Credentials>(CREDENTIALS_KEY);
  return isRegisteredProvider(credentials?.provider) ? credentials.provider : undefined;
}

export function extensionAvailable(): boolean {
  return typeof webext() !== 'undefined' && Boolean(webext().runtime?.id);
}

// 以前の配布版にだけ存在した接続先も解除できるよう、案内の取得時には未登録を許容する。
function webSession(account: Credentials | undefined, invalid: boolean) {
  if (!account || extensionAvailable() || !isRegisteredProvider(account.provider)) return;
  return cloudAdapter(account.provider).webSession?.(account, invalid);
}

// 再認証の結果を端末に保存する前に、未送信のカードを同じ相手に送れるか確かめる。
function requireSameStorage(current: Credentials | undefined, next: Credentials) {
  if (!current) return;
  if (current.provider === 'remotestorage' && next.provider === 'remotestorage') {
    // 同じアドレスでも、再接続時に保存先 URL が変わることがある。
    if (current.address === next.address && current.href === next.href) return;
  } else if (current.provider !== 'remotestorage' && next.provider === current.provider) {
    if (sameCloudAccount(current, next.address, next.accountId)) return;
    const session = webSession(current, false);
    if (session) throw new UserError(session.accountMismatch);
  }

  throw new UserError(
    uiText(
      '別の保存先に接続するには、先に現在の接続を解除してください。',
      'Disconnect the current storage before changing providers.',
    ),
  );
}

export function expiredSession() {
  return new UserError(
    uiText(
      'ストレージの認証が切れました。もう一度接続してください。',
      'Session expired. Reconnect to storage.',
    ),
  );
}

// ネイティブアプリが担当する認証処理。ブラウザの認証情報とは保存先を分ける。
export interface DeviceSession {
  restore(): Promise<Credentials | undefined>;
  authorize(provider: Credentials['provider']): Promise<Credentials>;
  save(credentials: Credentials): Promise<void>;
  refresh(credentials: Credentials, invalid: boolean): Promise<Credentials>;
  clear(): Promise<void>;
  readonly needsLogin: boolean;
}

export class SyncAccount {
  // OS版では認証と保管だけを差し替える。転送とアカウント照合は全端末で共通。
  constructor(readonly device?: DeviceSession) {}

  credentials?: Credentials;
  invalid = false;
  private reconnect?: 'resume' | 'choose';

  get webSession() {
    return this.device ? undefined : webSession(this.credentials, this.invalid);
  }

  get waitingForLogin() {
    return !!this.reconnect || !!this.device?.needsLogin;
  }

  get loginMode() {
    return this.webSession ? (this.reconnect ?? 'choose') : undefined;
  }

  loginFailed(reselect: boolean) {
    const session = this.webSession;
    if (!session?.needsLogin) return;
    this.reconnect = reselect ? 'choose' : 'resume';
    return session.rejection;
  }

  retrySilentLogin(error: unknown) {
    const provider = this.credentials?.provider;
    return (
      extensionAvailable() &&
      isRegisteredProvider(provider) &&
      cloudAdapter(provider).retrySilentLogin?.(error)
    );
  }

  async restore() {
    this.credentials = this.device
      ? await this.device.restore()
      : await getMeta<Credentials>(CREDENTIALS_KEY);
    return this.credentials ? getMeta<string>(LAST_SYNC_KEY) : undefined;
  }

  async acceptLogin(login: WebLogin, alive: () => void) {
    const next = await login(isRegisteredProvider, this.credentials?.provider);
    alive();
    // 認証中に配布版が変わっても、同梱されていない接続先には切り替えない。
    cloudAdapter(next.provider);
    requireSameStorage(this.credentials, next);
    await this.saveCredentials(next);
  }

  async authorize(provider: Credentials['provider'], address: string) {
    const credentials = this.device
      ? await this.device.authorize(provider)
      : await cloudAdapter(provider).authorize(address);
    requireAccount(credentials, provider);
    requireSameStorage(this.credentials, credentials);
    return credentials;
  }

  // 端末への保存が確定してから、同期中の画面でも新しい認証情報に切り替える。
  // 容量不足で失敗したら、次の同期では以前の期限を基に再度更新する。
  async saveCredentials(next: Credentials) {
    if (this.device) await this.device.save(next);
    else await setMeta(CREDENTIALS_KEY, next);
    this.credentials = next;
    this.invalid = false;
    this.reconnect = undefined;
  }

  async refreshCredentials(alive: () => void) {
    const credentials = this.credentials;
    if (!credentials) return;

    const adapter = cloudAdapter(credentials.provider);
    if (!this.device) assertCloudConfigured(credentials.provider);
    const invalid = this.invalid;
    const next = this.device
      ? await this.device.refresh(credentials, invalid)
      : await adapter.refresh(credentials, { inExtension: extensionAvailable(), invalid });
    alive();
    requireAccount(next, credentials.provider);
    requireSameStorage(credentials, next);
    // 認証の確認中に原本の転送が401になったら、同じトークンを有効に戻さない。
    if (!invalid && this.invalid && next.token === credentials.token) throw expiredSession();
    if (next === credentials) {
      this.invalid = false;
      return;
    }

    await this.saveCredentials(next);
    return next;
  }

  async afterSync(rs: RemoteStorage) {
    const account = this.credentials!;
    const next = cloudAdapter(account.provider).afterSync?.(rs, account);
    if (next && next !== account) {
      requireAccount(next, account.provider);
      requireSameStorage(account, next);
      await this.saveCredentials(next);
    }
  }

  async disconnect() {
    // キャッシュの消去に失敗しても次回起動時に再接続しないよう、先に認証情報を消す。
    if (this.device) {
      await this.device.clear();
      this.credentials = undefined;
      this.invalid = false;
    }
    const tx = await metaTransaction();
    await commitWrites(tx, () => {
      tx.objectStore('meta').put(null, CREDENTIALS_KEY);
      tx.objectStore('meta').delete(LAST_SYNC_KEY);
      tx.objectStore('meta').delete(SYNC_SUMMARY_KEY);
      tx.objectStore('meta').delete(CARD_VERSIONS_KEY);
    });
    this.credentials = undefined;
    this.reconnect = undefined;
    this.invalid = false;
  }
}
