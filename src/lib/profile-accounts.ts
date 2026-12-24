import { cloudAdapter, isRegisteredProvider } from '../integrations/cloud';
import { requireClient } from '../integrations/cloud/adapter';
import { assertCloudConfigured, getCloudSetup, type CloudCredentials } from './cloud-auth';
import { webext } from './extension';
import { uiText } from './i18n';
import { commitWrites, request } from './indexed-db';
import { protectCredential, readCredential, sameCredential } from './credential-store';
import { mainDatabase } from './profile-context';
import { disconnectProfileAccount } from './profiles';
import { UserError } from './user-error';
import { beginWebLogin, isWebApp, LAST_HANDOFF_CLEANUP_KEY, type WebLogin } from './web-auth';

type Provider = CloudCredentials['provider'];
export type ProfileAccount = { id: string; provider: Provider; address: string; main?: boolean };

const mainKey = 'truefav:sync-credentials';
const prefix = 'truefav:profile-account:';
const removed = 'truefav:profile-account-removed:';

function unavailable() {
  return new UserError(
    uiText(
      'プロファイルの保存先を確認できません。同じアカウントで再接続してください。',
      'Could not verify this profile’s storage. Reconnect with the same account.',
    ),
  );
}

function checkId(id: string) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw unavailable();
}

function supported(provider: unknown): provider is Provider {
  return (provider === 'googledrive' || provider === 'dropbox') && isRegisteredProvider(provider);
}

// メールアドレスの再利用や、Web版と拡張版のクライアントIDの違いで保存先を取り違えない。
async function describe(credentials: CloudCredentials): Promise<ProfileAccount> {
  const { provider, accountId, address } = credentials;
  if (!supported(provider) || !accountId || typeof accountId !== 'string' || !address) throw unavailable();
  const bytes = new TextEncoder().encode(JSON.stringify([provider, accountId]));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const id = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return { id, provider, address };
}

function verifyClient(account: CloudCredentials) {
  if (!supported(account.provider) || !account.token) throw unavailable();
  assertCloudConfigured(account.provider);
  const setup = getCloudSetup();
  requireClient(
    account.clientId,
    account.provider === 'googledrive' ? setup.googleClientId : setup.dropboxAppKey,
  );
}

// アプリ版のメイン接続はOS管理。別アカウント用の保護・照合・切断は各版で共有する。
export interface ProfileAuth {
  readMain(): Promise<CloudCredentials | undefined>;
  verifyClient(account: CloudCredentials): void;
  refresh(account: CloudCredentials): Promise<CloudCredentials>;
}

export async function profileAccounts(auth?: ProfileAuth): Promise<ProfileAccount[]> {
  const meta = (await mainDatabase()).transaction('meta').objectStore('meta');
  const [main, extra] = await Promise.all([
    auth ? auth.readMain() : request<CloudCredentials | undefined>(meta.get(mainKey)),
    request<CloudCredentials[]>(meta.getAll(IDBKeyRange.bound(prefix, prefix + '\uffff'))),
  ]);
  const accounts = new Map<string, ProfileAccount>();
  // 提供元IDのない旧設定は再認証するまで共有しない。メインの通常同期には触れない。
  if (main?.accountId && supported(main.provider)) {
    const account = await describe(main);
    accounts.set(account.id, { ...account, main: true });
  }
  for (const item of extra) {
    if (!item?.accountId || !supported(item.provider)) continue;
    const account = await describe(item);
    accounts.set(account.id, account);
  }
  return [...accounts.values()];
}

export async function rememberProfileAccount(
  account: CloudCredentials,
  created: number,
  expectedId?: string,
  auth?: ProfileAuth,
) {
  (auth?.verifyClient ?? verifyClient)(account);
  const info = await describe(account);
  if (expectedId !== undefined && info.id !== expectedId) throw unavailable();
  const protectedAccount = await protectCredential(prefix + info.id, account);
  const tx = (await mainDatabase()).transaction('meta', 'readwrite');
  await commitWrites(tx, async () => {
    const meta = tx.objectStore('meta');
    // 認証中に別タブで解除されたアカウントを復活させない。
    for (const key of [removed + info.id, LAST_HANDOFF_CLEANUP_KEY]) {
      const time = await request<number | undefined>(meta.get(key));
      if (time !== undefined && (!Number.isSafeInteger(time) || time >= created)) throw unavailable();
    }
    meta.put(protectedAccount, prefix + info.id);
  });
  return info;
}

export async function authorizeProfileAccount(
  provider: Provider,
  expectedId?: string,
): Promise<ProfileAccount | undefined> {
  if (!supported(provider)) throw unavailable();
  if (expectedId !== undefined) checkId(expectedId);
  assertCloudConfigured(provider);
  const adapter = cloudAdapter(provider);
  if (!webext()?.runtime?.id) {
    if (!isWebApp()) throw unavailable();
    await beginWebLogin(provider, undefined, { expectedId });
    return;
  }
  const created = Date.now();
  if (!(await webext().permissions.request({ origins: [...adapter.origins] })))
    throw new UserError(uiText('保存先へのアクセス許可が必要です。', 'Storage permission required.'));
  const account = await adapter.authorize('');
  if (account.provider !== provider) throw unavailable();
  return rememberProfileAccount(account, created, expectedId);
}

export function profileLoginPending(login?: WebLogin): boolean {
  return !!login?.profile;
}

const consumed = new WeakSet<WebLogin>();

export async function completeProfileLogin(login: WebLogin): Promise<ProfileAccount> {
  const intent = login.profile;
  if (!intent || !supported(intent.provider) || consumed.has(login)) throw unavailable();
  consumed.add(login);
  const account = await login(
    (provider) => provider === intent.provider && supported(provider),
    undefined,
    'profile',
  );
  if (account.provider !== intent.provider) throw unavailable();
  return rememberProfileAccount(account, intent.created, intent.expectedId);
}

// 端末内の選択に一致する保存先だけを使う。メインに接続済みの情報は借りるだけで、
// 追加したアカウントの更新・解除ではメイン用の認証情報を書き換えない。
async function refreshInBrowser(current: CloudCredentials) {
  const adapter = cloudAdapter(current.provider);
  const inExtension = !!webext()?.runtime?.id;
  if (inExtension && !(await webext().permissions.contains({ origins: [...adapter.origins] })))
    throw new UserError(uiText('保存先へのアクセス許可が必要です。', 'Storage permission required.'));
  return adapter.refresh(current, { inExtension, invalid: false });
}

export async function profileCredentials(id: string, auth?: ProfileAuth): Promise<CloudCredentials> {
  checkId(id);
  const database = await mainDatabase();
  const extra = await readCredential<CloudCredentials>(database, prefix + id);
  const native = !extra.value && auth;
  const key = extra.value ? prefix + id : mainKey;
  const { stored, value: current } = extra.value
    ? extra
    : native
      ? { stored: undefined, value: await native.readMain() }
      : await readCredential<CloudCredentials>(database, mainKey);
  if (!current || (await describe(current)).id !== id) throw unavailable();
  const verify = auth?.verifyClient ?? verifyClient;
  verify(current);
  const next = await (auth ? auth.refresh(current) : refreshInBrowser(current));
  if (next.provider !== current.provider || next.accountId !== current.accountId) throw unavailable();
  verify(next);
  if (native) {
    const latest = await native.readMain();
    if (!latest || (await describe(latest)).id !== id) throw unavailable();
    return next;
  }

  // 照会・更新中に保存先の変更があれば、その同期を始めず再操作を待つ。
  const update = !!extra.value && next !== current;
  const protectedAccount = update ? await protectCredential(key, next) : undefined;
  const tx = database.transaction('meta', update ? 'readwrite' : 'readonly');
  await commitWrites(tx, async () => {
    const store = tx.objectStore('meta');
    if (!sameCredential(stored, await request(store.get(key)))) throw unavailable();
    if (update) store.put(protectedAccount, key);
  });
  return next;
}

export async function removeProfileAccount(id: string) {
  checkId(id);
  await disconnectProfileAccount(id, async (meta) => {
    if (!(await request(meta.getKey(prefix + id)))) throw unavailable();
    meta.delete(prefix + id);
    meta.put(Date.now(), removed + id);
  });
}
