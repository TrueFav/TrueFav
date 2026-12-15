import { uiText } from './i18n';
import {
  createPKCE,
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
export type WebLogin = (registered?: (provider: unknown) => boolean) => Promise<Credentials>;

// 認証画面から戻ったときに必要な情報だけを、接続先ごとに持つ。
type ProviderState =
  | { provider: 'remotestorage'; info: StorageInfo }
  | { provider: 'dropbox'; clientId: string; verifier: string }
  | { provider: 'googledrive'; clientId: string };

type Pending = ProviderState & { redirect: string; state: string; created: number };

const key = 'truefav:web-authorization';
const retry = uiText(
  '認証を確認できませんでした。同じブラウザで保存先にもう一度接続してください。',
  'Couldn’t verify authorization. Connect again in the same browser.',
);

export function isWebApp() {
  return typeof location !== 'undefined' && /^https?:$/.test(location.protocol);
}

export function webRedirect(page = location.href) {
  return new URL('./index.html', page).href;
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
): { token: string; expiresAt?: number } {
  const result = new URL(callback);
  const expected = new URL(redirect);
  if (result.origin !== expected.origin || result.pathname !== expected.pathname || result.search)
    throw new Error(uiText('認証の戻り先が一致しません。', 'Redirect URI mismatch.'));

  const params = new URLSearchParams(result.hash.slice(1));
  if (!expectedState || params.getAll('state').length !== 1 || params.get('state') !== expectedState)
    throw new Error(retry);
  if (params.has('error'))
    throw new Error(uiText('ストレージへのアクセスが許可されませんでした。', 'Storage permission denied.'));

  const token = params.get('access_token');
  if (!token || params.getAll('access_token').length !== 1 || token.length > 16_384)
    throw new Error(uiText('認証トークンを取得できませんでした。', 'Couldn’t obtain an access token.'));
  const expiry = Number(params.get('expires_in'));
  return {
    token,
    ...(Number.isFinite(expiry) && expiry > 0 ? { expiresAt: Date.now() + expiry * 1000 } : {}),
  };
}

export async function beginWebLogin(target: StorageInfo | 'googledrive' | 'dropbox') {
  if (!window.isSecureContext)
    throw new Error(uiText('同期にはHTTPS接続が必要です。', 'Sync requires HTTPS.'));

  const redirect = webRedirect();
  const { googleClientId, dropboxAppKey } = getCloudSetup();
  const pkce = await createPKCE();

  let pending: ProviderState;
  let destination: string;
  if (target === 'dropbox') {
    pending = { provider: target, clientId: dropboxAppKey, verifier: pkce.verifier };
    destination = dropboxAuthorizationURL(dropboxAppKey, redirect, pkce);
  } else if (target === 'googledrive') {
    pending = { provider: target, clientId: googleClientId };
    const query = new URLSearchParams({
      client_id: googleClientId,
      redirect_uri: redirect,
      response_type: 'token',
      scope: GOOGLE_SCOPES.join(' '),
      state: pkce.state,
      include_granted_scopes: 'false',
      prompt: 'select_account',
    });
    destination = 'https://accounts.google.com/o/oauth2/v2/auth?' + query;
  } else {
    pending = { provider: 'remotestorage', info: target };
    destination = remoteAuthorizationURL(target, redirect, pkce.state);
  }

  // 認証を始めたタブだけで照合できるように、移動する前に sessionStorage に記録する。
  sessionStorage.setItem(
    key,
    JSON.stringify({ ...pending, redirect, state: pkce.state, created: Date.now() }),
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

  history.replaceState(null, '', callback.pathname);

  // 戻り先を再読み込みしても、同じ認証情報を二度使わないようにする。
  let pending: Pending | undefined;
  try {
    const raw = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    if (raw) pending = JSON.parse(raw);
  } catch {
    // タブ内の保存情報が読めない場合は、次の確認で再接続を案内する。
  }

  // 同期を担当するタブが決まってから、この関数で認証を完了する。
  return async (registered) => {
    if (
      !pending ||
      (registered && !registered(pending.provider)) ||
      !pending.state ||
      pending.redirect !== webRedirect() ||
      !Number.isFinite(pending.created) ||
      pending.created > Date.now() ||
      Date.now() - pending.created > 10 * 60_000
    )
      throw new Error(retry);

    const { redirect, state } = pending;
    if (pending.provider === 'dropbox') {
      if (getCloudSetup().dropboxAppKey !== pending.clientId) throw new Error(retry);
      return finishDropbox(pending.clientId, redirect, callback.href, state, pending.verifier);
    }

    // Google Drive と remoteStorage は URL の # 以降にトークンが返る。
    const token = parseAuthorizationResult(callback.href, redirect, state);
    if (pending.provider === 'remotestorage') return { ...pending.info, provider: 'remotestorage', ...token };

    // Google Drive では、要求したファイル単位の権限だけが許可されたことも確かめる。
    if (pending.provider !== 'googledrive' || getCloudSetup().googleClientId !== pending.clientId)
      throw new Error(retry);
    if (
      !token.expiresAt ||
      fragment.getAll('scope').length !== 1 ||
      fragment.get('scope') !== GOOGLE_SCOPES[0] ||
      fragment.get('token_type')?.toLowerCase() !== 'bearer'
    ) {
      throw new Error(
        uiText(
          'Google Driveのファイル単位のアクセス権を確認できませんでした。',
          'Couldn’t verify per-file Drive permission.',
        ),
      );
    }

    return { ...(await googleAccount(pending.clientId, token.token)), expiresAt: token.expiresAt };
  };
}
