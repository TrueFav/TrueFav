import { webext } from './extension';
import { uiText } from './i18n';
import configured from '../../truefav.config.json';
import { GOOGLE_SCOPES } from './drive-scope';

export { GOOGLE_SCOPES };

export type CloudProvider = 'remotestorage' | 'googledrive' | 'dropbox';

export interface CloudCredentials {
  provider: 'googledrive' | 'dropbox';
  address: string;
  accountId?: string;
  clientId: string;
  token: string;
  refreshToken?: string;
  expiresAt?: number;
}

// 古い接続設定にはアカウント ID がない。取得できた後は、同じメールアドレスでも
// ID が異なる場合や今回の認証で確認できない場合に、保存先を引き継がない。
export function sameCloudAccount(previous: CloudCredentials, address: string, accountId?: string) {
  return previous.address === address && (!previous.accountId || previous.accountId === accountId);
}

export const DROPBOX_SCOPES = [
  'account_info.read',
  'files.metadata.read',
  'files.content.read',
  'files.content.write',
];

const TOKEN_ENDPOINT = 'https://api.dropboxapi.com/oauth2/token';
const TIMEOUT = 20_000;

// 認証情報を破棄する判断に使う。通信断や権限不足とは区別する。
export class CloudUnauthorized extends Error {}

// Google のクライアント ID は、拡張版ではマニフェスト、Web 版では配信ページから読む。
export function getCloudSetup() {
  const inExtension = typeof webext() !== 'undefined' && Boolean(webext().runtime?.id);
  const webClient =
    typeof document !== 'undefined' && typeof location !== 'undefined' && /^https?:$/.test(location.protocol)
      ? (document.querySelector<HTMLMetaElement>('meta[name="truefav-google-client"]')?.content ?? '')
      : configured.googleClientId;
  const googleClientId = String(
    inExtension ? (webext().runtime.getManifest?.().oauth2?.client_id ?? '') : (webClient ?? ''),
  ).trim();
  const dropboxAppKey = String(configured.dropboxAppKey ?? '').trim();

  return {
    googleClientId,
    dropboxAppKey,
    googleConfigured:
      (!inExtension || !!webext().identity?.getAuthToken) &&
      /^[-\w]+\.apps\.googleusercontent\.com$/.test(googleClientId),
    dropboxConfigured: /^[a-zA-Z0-9_-]{5,200}$/.test(dropboxAppKey),
  };
}

export function assertCloudConfigured(provider: CloudProvider): void {
  const setup = getCloudSetup();

  if (provider === 'googledrive' && !setup.googleConfigured)
    throw new Error(
      uiText(
        'Google Drive接続は準備中です。開発者によるGoogle OAuthの設定が必要です。',
        'Set up Google OAuth to connect to Drive.',
      ),
    );

  if (provider === 'dropbox' && !setup.dropboxConfigured)
    throw new Error(
      uiText(
        'Dropbox接続は準備中です。開発者によるDropboxアプリの設定が必要です。',
        'Set up Dropbox to connect.',
      ),
    );
}

function extensionIdentity(): typeof chrome.identity {
  if (typeof webext() === 'undefined' || !webext().runtime?.id || !webext().identity)
    throw new Error(
      uiText('Chrome拡張として読み込むとクラウドに接続できます。', 'Open the Chrome extension to connect.'),
    );
  return webext().identity;
}

function secret(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value || value.length > 32_768)
    throw new Error(
      uiText(
        '{0}を取得できませんでした。もう一度接続してください。',
        'Couldn’t get {0}. Reconnect and try again.',
        label,
      ),
    );
  return value;
}

function expiry(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)
    throw new Error(
      uiText('認証の有効期限を確認できませんでした。', 'Couldn’t verify the authorization expiry.'),
    );
  return Date.now() + value * 1000;
}

// 認証用の通信にはブラウザの Cookie を付けず、別の URL への転送も許可しない。
async function jsonRequest(url: string, init: RequestInit): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT),
    });
  } catch {
    throw new Error(
      uiText(
        '保存先と通信できませんでした。通信状態を確認して再試行してください。',
        'Unable to reach storage. Check your connection and try again.',
      ),
    );
  }

  if (!response.ok) {
    const message =
      response.status === 400 || response.status === 401
        ? uiText(
            '保存先の認証が切れました。もう一度接続してください。',
            'Authorization expired. Reconnect to storage.',
          )
        : uiText('保存先と通信できませんでした（{0}）。', 'Storage request failed ({0}).', response.status);
    if (response.status === 401) throw new CloudUnauthorized(message);
    throw new Error(message);
  }

  const text = await response.text();
  if (text.length > 1_000_000)
    throw new Error(uiText('保存先からの応答が大きすぎます。', 'Storage response too large.'));

  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw new Error(uiText('保存先から不正な応答が返されました。', 'Invalid storage response.'));
  }
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

// Dropbox の認証画面には challenge を送り、コードを交換するときに元の verifier を送る。
export async function createPKCE(): Promise<{ verifier: string; challenge: string; state: string }> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(64)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));

  return {
    verifier,
    challenge: base64url(new Uint8Array(digest)),
    state: base64url(crypto.getRandomValues(new Uint8Array(32))),
  };
}

export function parseDropboxCallback(callback: string, redirect: string, state: string): string {
  const result = new URL(callback),
    expected = new URL(redirect);

  // 戻り先と state の両方が、今回開いた認証画面と一致するか確認する。
  if (result.origin !== expected.origin || result.pathname !== expected.pathname || result.hash)
    throw new Error(uiText('認証の戻り先が一致しません。', 'Redirect URI mismatch.'));
  if (result.searchParams.getAll('state').length !== 1 || result.searchParams.get('state') !== state)
    throw new Error(
      uiText(
        '認証を確認できませんでした。もう一度接続してください。',
        'Couldn’t verify authorization. Connect again.',
      ),
    );

  if (result.searchParams.has('error'))
    throw new Error(uiText('Dropboxへのアクセスが許可されませんでした。', 'Dropbox permission denied.'));
  if (result.searchParams.getAll('code').length !== 1)
    throw new Error(uiText('Dropboxの認証コードが不正です。', 'Invalid Dropbox authorization code.'));
  return secret(result.searchParams.get('code'), uiText('認証コード', 'authorization code'));
}

export function dropboxAuthorizationURL(
  clientId: string,
  redirect: string,
  pkce: { challenge: string; state: string },
): string {
  const url = new URL('https://www.dropbox.com/oauth2/authorize');
  for (const [key, value] of Object.entries({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: 'code',
    code_challenge: pkce.challenge,
    code_challenge_method: 'S256',
    state: pkce.state,
    token_access_type: 'offline',
    scope: DROPBOX_SCOPES.join(' '),
  }))
    url.searchParams.set(key, value);

  return url.href;
}

export async function exchangeDropboxCode(
  clientId: string,
  redirect: string,
  code: string,
  verifier: string,
): Promise<{ token: string; refreshToken: string; expiresAt: number; accountId: string }> {
  const data = await jsonRequest(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirect,
      code,
      code_verifier: verifier,
      grant_type: 'authorization_code',
    }),
  });

  if (String(data.token_type).toLowerCase() !== 'bearer')
    throw new Error(
      uiText('Dropboxの認証方式を確認できませんでした。', 'Unrecognized Dropbox authorization method.'),
    );

  // トークンを取得できても、読み書きに必要な権限が揃うまでは接続を確定しない。
  const granted = typeof data.scope === 'string' ? data.scope.split(/\s+/) : [];
  if (!DROPBOX_SCOPES.every((scope) => granted.includes(scope)))
    throw new Error(
      uiText(
        'Dropboxの保存と読み込みに必要なアクセスが許可されませんでした。',
        'Missing Dropbox read or write access.',
      ),
    );

  return {
    token: secret(data.access_token, uiText('認証トークン', 'access token')),
    refreshToken: secret(data.refresh_token, uiText('更新用トークン', 'refresh token')),
    expiresAt: expiry(data.expires_in),
    accountId: secret(data.account_id, uiText('アカウント情報', 'account information')),
  };
}

export async function authorizeDropbox(): Promise<CloudCredentials> {
  assertCloudConfigured('dropbox');
  const identity = extensionIdentity(),
    clientId = getCloudSetup().dropboxAppKey;
  const redirect = identity.getRedirectURL('dropbox'),
    pkce = await createPKCE();

  const callback = await identity.launchWebAuthFlow({
    url: dropboxAuthorizationURL(clientId, redirect, pkce),
    interactive: true,
  });
  if (!callback)
    throw new Error(uiText('Dropboxの認証がキャンセルされました。', 'Dropbox authorization canceled.'));

  return finishDropbox(clientId, redirect, callback, pkce.state, pkce.verifier);
}

export async function finishDropbox(
  clientId: string,
  redirect: string,
  callback: string,
  state: string,
  verifier: string,
): Promise<CloudCredentials> {
  const tokens = await exchangeDropboxCode(
    clientId,
    redirect,
    parseDropboxCallback(callback, redirect, state),
    verifier,
  );

  // 表示するメールアドレスが、認証した Dropbox アカウントのものかを ID で確かめる。
  const account = await jsonRequest('https://api.dropboxapi.com/2/users/get_current_account', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokens.token}` },
  });
  if (account.account_id !== tokens.accountId)
    throw new Error(
      uiText('Dropboxのアカウントを確認できませんでした。', 'Couldn’t verify the Dropbox account.'),
    );

  return {
    provider: 'dropbox',
    clientId,
    ...tokens,
    address: secret(account.email, uiText('アカウント情報', 'account information')),
  };
}

export async function refreshDropbox(credentials: CloudCredentials): Promise<CloudCredentials> {
  if (credentials.provider !== 'dropbox' || !credentials.refreshToken)
    throw new Error(uiText('Dropboxにもう一度接続してください。', 'Reconnect to Dropbox.'));

  const data = await jsonRequest(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: credentials.clientId,
      refresh_token: credentials.refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  if (String(data.token_type).toLowerCase() !== 'bearer')
    throw new Error(
      uiText('Dropboxの認証方式を確認できませんでした。', 'Unrecognized Dropbox authorization method.'),
    );

  // トークンだけを更新する応答には ID が含まれないことがある。返された場合は照合する。
  if (data.account_id !== undefined && credentials.accountId && data.account_id !== credentials.accountId)
    throw new Error(
      uiText('Dropboxのアカウントを確認できませんでした。', 'Couldn’t verify the Dropbox account.'),
    );

  return {
    ...credentials,
    token: secret(data.access_token, uiText('認証トークン', 'access token')),
    expiresAt: expiry(data.expires_in),
  };
}

export async function authorizeGoogle(
  interactive: boolean,
  previous?: CloudCredentials,
  invalidate = false,
): Promise<CloudCredentials> {
  assertCloudConfigured('googledrive');
  const identity = extensionIdentity(),
    clientId = getCloudSetup().googleClientId;

  if (previous && previous.clientId !== clientId)
    throw new Error(
      uiText(
        'Google接続の設定が変わりました。接続を解除してもう一度接続してください。',
        'Google settings changed. Disconnect and reconnect.',
      ),
    );

  // 期限切れなどで拒否されたトークンは、Chrome が再利用しないように先に取り除く。
  const [scope] = GOOGLE_SCOPES;
  if (previous?.token && invalidate) {
    await identity.removeCachedAuthToken({ token: previous.token });
  }

  let result: chrome.identity.GetAuthTokenResult;
  try {
    result = await identity.getAuthToken({
      interactive,
      scopes: GOOGLE_SCOPES,
      enableGranularPermissions: true,
    });
  } catch {
    throw new Error(
      interactive
        ? uiText(
            'Google Driveへの接続が完了しませんでした。Chromeへのログインとアクセス許可を確認してください。',
            'Check that you are signed in to Chrome and have granted Drive access.',
          )
        : uiText('Google Driveにもう一度接続してください。', 'Reconnect to Google Drive.'),
    );
  }

  const token = secret(result.token, uiText('Googleの認証トークン', 'Google access token'));

  // キャッシュから得たトークンも、Drive に接続する前に実際の権限を確認する。
  const granted = result.grantedScopes;
  const broader = granted?.some((s) => /\/auth\/drive(?:\.|$)/.test(s) && s !== scope);
  if (!granted?.includes(scope) || broader) {
    await identity.removeCachedAuthToken({ token });
    if (broader)
      throw new Error(
        uiText(
          '以前のGoogle Drive権限が残っています。Googleアカウントの接続管理でTrueFavのアクセス権を削除し、再接続してください。',
          'Revoke previous TrueFav permissions in your Google account and reconnect.',
        ),
      );

    throw new Error(
      uiText(
        'Google Driveのファイル単位のアクセス権を確認できませんでした。もう一度接続してください。',
        'Couldn’t verify per-file access to Google Drive.',
      ),
    );
  }

  // 明示的に再取得したときは、同じ値が返っても有効性を確認する。
  if (!invalidate && token === previous?.token) return previous;

  try {
    return await googleAccount(clientId, token, previous);
  } catch (error) {
    // 本人確認で拒否されたのは今回受け取ったトークン。前回の接続情報は維持する。
    if (error instanceof CloudUnauthorized) await identity.removeCachedAuthToken({ token });
    throw error;
  }
}

export async function googleAccount(
  clientId: string,
  token: string,
  previous?: CloudCredentials,
): Promise<CloudCredentials> {
  const data = await jsonRequest('https://www.googleapis.com/drive/v2/about?fields=user', {
    headers: { Authorization: `Bearer ${token}` },
  });

  const user = data.user as { emailAddress?: unknown; permissionId?: unknown } | undefined;
  const address = secret(user?.emailAddress, uiText('Googleのアカウント情報', 'Google account details'));
  const accountId = typeof user?.permissionId === 'string' ? user.permissionId.trim() : undefined;

  // ブラウザ側でアカウントを切り替えても、保存先が自動で変わらないようにする。
  if (previous && !sameCloudAccount(previous, address, accountId))
    throw new Error(
      uiText(
        'ChromeのGoogleアカウントが変わりました。先に接続を解除してください。',
        'Google account changed. Disconnect before switching accounts.',
      ),
    );

  return {
    provider: 'googledrive',
    clientId,
    token,
    address,
    ...(accountId ? { accountId } : {}),
  };
}
