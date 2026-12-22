import { uiText } from './i18n';
import { getMeta } from './repository';
import { UserError } from './user-error';
import {
  createPKCE,
  driveAccessUnverified,
  dropboxAuthorizationURL,
  finishDropbox,
  getCloudSetup,
  googleAccount,
  GOOGLE_SCOPES,
  type CloudCredentials,
} from './cloud-auth';

export interface StorageInfo {
  address: string;
  href: string;
  authURL: string;
  storageApi: string;
  properties: Record<string, unknown>;
}

export interface RemoteCredentials extends StorageInfo {
  provider: 'remotestorage';
  token: string;
  expiresAt?: number;
}

export type Credentials = RemoteCredentials | CloudCredentials;
// 認証画面を開いている間に配布版が変わる場合がある。
// 保存先が外れた後はコードの交換やアカウント照会も始めない。
export interface WebLogin {
  (
    registered?: (provider: unknown) => boolean,
    currentProvider?: Credentials['provider'],
    purpose?: 'profile',
  ): Promise<Credentials>;
  profile?: { provider?: Credentials['provider']; expectedId?: string; created: number };
}

// 認証画面から戻ったときに必要な情報だけを、接続先ごとに持つ。
type ProviderState =
  | { provider: 'remotestorage'; info: StorageInfo }
  | { provider: 'dropbox'; clientId: string; verifier: string }
  | { provider: 'googledrive'; clientId: string; reconnect?: boolean };

type Pending = ProviderState & {
  redirect: string;
  state: string;
  created: number;
  profile?: { expectedId?: string };
};

const key = 'truefav:web-authorization';
const profileKey = 'truefav:profile-web-authorization';
export const LAST_HANDOFF_CLEANUP_KEY = 'truefav:last-handoff-cleanup';

function retryAuthorization() {
  return new UserError(
    uiText(
      '認証を確認できませんでした。同じブラウザでもう一度接続してください。',
      'Couldn’t verify authorization. Connect again in the same browser.',
    ),
  );
}

export function isWebApp() {
  return typeof location !== 'undefined' && /^https?:$/.test(location.protocol);
}

export function webRedirect(page = location.href) {
  return new URL('./index.html', page).href;
}

// Web版のDriveは更新用トークンを持たない。転送開始直前の失効も避ける。
export function driveWebLoginRequired(expiresAt: number | undefined, invalid = false) {
  return invalid || !expiresAt || !Number.isFinite(expiresAt) || expiresAt <= Date.now() + 15_000;
}

export function remoteAuthorizationURL(info: StorageInfo, redirect: string, state: string) {
  const url = new URL(info.authURL);
  const params = {
    redirect_uri: redirect,
    client_id: new URL(redirect).origin,
    scope: 'truefav:rw',
    response_type: 'token',
    state,
  };

  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  return url.href;
}

export function parseAuthorizationResult(
  callback: string,
  redirect: string,
  expectedState: string,
  receivedAt = Date.now(),
): { token: string; expiresAt?: number } {
  if (!URL.canParse(callback) || !URL.canParse(redirect)) throw retryAuthorization();
  const result = new URL(callback);
  const expected = new URL(redirect);
  if (result.origin !== expected.origin || result.pathname !== expected.pathname || result.search)
    throw retryAuthorization();

  const params = new URLSearchParams(result.hash.slice(1));
  if (!expectedState || params.getAll('state').length !== 1 || params.get('state') !== expectedState)
    throw retryAuthorization();
  if (params.has('error'))
    throw new UserError(uiText('保存先へのアクセスが許可されませんでした。', 'Storage permission denied.'));

  const token = params.get('access_token');
  if (!token || params.getAll('access_token').length !== 1 || token.length > 16_384)
    throw retryAuthorization();
  const expiry = Number(params.get('expires_in'));
  return {
    token,
    ...(Number.isFinite(expiry) && expiry > 0 ? { expiresAt: receivedAt + expiry * 1000 } : {}),
  };
}

export async function beginWebLogin(
  target: StorageInfo | 'googledrive' | 'dropbox',
  reconnect?: 'choose' | 'resume',
  profile?: { expectedId?: string },
) {
  if (!window.isSecureContext)
    throw new UserError(
      uiText('同期するにはTrueFavをHTTPSで開いてください。', 'Open TrueFav over HTTPS to sync.'),
    );

  const redirect = webRedirect();
  const { googleClientId, dropboxAppKey } = getCloudSetup();
  const pkce = await createPKCE();
  // 用途も state に含めて照合し、旧版に戻った場合もメインの同期には渡さない。
  if (profile) pkce.state = 'profile.' + pkce.state;

  let pending: ProviderState;
  let destination: string;
  if (target === 'dropbox') {
    pending = { provider: target, clientId: dropboxAppKey, verifier: pkce.verifier };
    destination = dropboxAuthorizationURL(dropboxAppKey, redirect, pkce);
  } else if (target === 'googledrive') {
    pending = { provider: target, clientId: googleClientId, reconnect: !!reconnect };
    const query = new URLSearchParams({
      client_id: googleClientId,
      redirect_uri: redirect,
      response_type: 'token',
      scope: GOOGLE_SCOPES.join(' '),
      state: pkce.state,
      include_granted_scopes: 'false',
    });
    // 再接続ではGoogle側の既存セッションを利用できる。メールアドレスはURLに含めない。
    if (reconnect !== 'resume') query.set('prompt', 'select_account');
    destination = 'https://accounts.google.com/o/oauth2/v2/auth?' + query;
  } else {
    pending = { provider: 'remotestorage', info: target };
    destination = remoteAuthorizationURL(target, redirect, pkce.state);
  }

  // 認証を始めたタブだけで照合できるように、移動する前に sessionStorage に記録する。
  sessionStorage.setItem(
    profile ? profileKey : key,
    JSON.stringify({ ...pending, redirect, state: pkce.state, created: Date.now(), profile }),
  );
  location.assign(destination);
}

// カードの表示や同期を始める前に、認証結果をアドレス欄と履歴から取り除く。
export function takeWebLogin(): WebLogin | undefined {
  if (!isWebApp()) return;

  const callback = new URL(location.href);
  const fragment = new URLSearchParams(callback.hash.slice(1));
  if (
    !(
      callback.searchParams.has('code') ||
      callback.searchParams.has('error') ||
      fragment.has('access_token') ||
      fragment.has('error')
    )
  )
    return;

  const receivedAt = Date.now();
  history.replaceState(null, '', callback.pathname);

  // 戻り先を再読み込みしても、同じ認証情報を二度使わないようにする。
  const state = callback.searchParams.get('state') ?? fragment.get('state');
  const forProfile = !!state?.startsWith('profile.');
  const pendingKey = forProfile ? profileKey : key;
  let pending: Pending | undefined;
  try {
    const raw = sessionStorage.getItem(pendingKey);
    sessionStorage.removeItem(pendingKey);
    if (raw) pending = JSON.parse(raw);
  } catch {
    // タブ内の保存情報が読めない場合は、次の確認で再接続を案内する。
  }

  // 同期を担当するタブが決まってから、この関数で認証を完了する。
  const login: WebLogin = async (registered, currentProvider, purpose) => {
    if (
      !pending ||
      forProfile !== (purpose === 'profile') ||
      forProfile !== !!pending.profile ||
      (registered && !registered(pending.provider)) ||
      !pending.state ||
      pending.redirect !== webRedirect() ||
      !Number.isFinite(pending.created) ||
      pending.created > Date.now() ||
      Date.now() - pending.created > 10 * 60_000
    )
      throw retryAuthorization();

    // 外部の認証画面にいるタブはWeb版のロックを保持しない。同期担当になった時点で
    // 別タブの容量解放を確認し、それ以前の認証では接続を再開しない。
    const released = await getMeta<number>(LAST_HANDOFF_CLEANUP_KEY);
    if (released !== undefined && (!Number.isSafeInteger(released) || pending.created <= released))
      throw retryAuthorization();

    const { redirect, state } = pending;
    if (pending.provider === 'dropbox') {
      if (getCloudSetup().dropboxAppKey !== pending.clientId) throw retryAuthorization();
      return finishDropbox(pending.clientId, redirect, callback.href, state, pending.verifier);
    }

    // Google Drive と remoteStorage は URL の # 以降にトークンが返る。
    // 他のタブが同期を担当していた時間を、有効期限に足さない。
    const token = parseAuthorizationResult(callback.href, redirect, state, receivedAt);
    if (pending.provider === 'remotestorage') return { ...pending.info, provider: 'remotestorage', ...token };

    // Google Drive では、要求したファイル単位の権限だけが許可されたことも確かめる。
    if (pending.provider !== 'googledrive' || getCloudSetup().googleClientId !== pending.clientId)
      throw retryAuthorization();
    // 別タブで解除した接続を認証画面からの復帰で復活させない。本人の一致は保存前にも確認する。
    if (pending.reconnect && currentProvider !== 'googledrive') throw retryAuthorization();
    if (driveWebLoginRequired(token.expiresAt)) throw retryAuthorization();
    if (
      fragment.getAll('scope').length !== 1 ||
      fragment.get('scope') !== GOOGLE_SCOPES[0] ||
      fragment.get('token_type')?.toLowerCase() !== 'bearer'
    ) {
      throw driveAccessUnverified();
    }

    return { ...(await googleAccount(pending.clientId, token.token)), expiresAt: token.expiresAt };
  };
  // 古い戻り先を再度開いたときも、追加用の失敗はメインの同期に渡さない。
  if (forProfile)
    login.profile = {
      provider: pending?.provider,
      expectedId: pending?.profile?.expectedId,
      created: pending?.created ?? 0,
    };
  return login;
}
