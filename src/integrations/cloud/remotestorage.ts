import { uiText } from '../../lib/i18n';
import { webext } from '../../lib/extension';
import {
  parseAuthorizationResult,
  remoteAuthorizationURL,
  type StorageInfo,
  type RemoteCredentials,
} from '../../lib/web-auth';
import { deadline, NETWORK_TIMEOUT, requireAccount, type CloudAdapter } from './adapter';

export function requireHttps(input: unknown): string {
  if (typeof input !== 'string')
    throw new Error(uiText('ストレージの接続情報が不正です。', 'Invalid storage configuration.'));

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error(uiText('ストレージの接続情報が不正です。', 'Invalid storage configuration.'));
  }

  if (url.protocol !== 'https:' || url.username || url.password || url.hash)
    throw new Error(uiText('HTTPSのストレージのみ接続できます。', 'Storage must use HTTPS.'));
  return url.href;
}

export function parseStorageInfo(address: string, data: unknown): StorageInfo {
  const profile = data as {
    links?: Array<{ rel?: string; href?: string; type?: string; properties?: Record<string, unknown> }>;
  };
  const link = Array.isArray(profile?.links)
    ? profile.links.find((item) => item?.rel === 'remotestorage')
    : undefined;
  if (!link)
    throw new Error(
      uiText(
        'このアドレスのremoteStorage接続情報が見つかりませんでした。',
        'No remoteStorage account found at this address.',
      ),
    );

  const properties = link.properties ?? {};
  const href = requireHttps(link.href);
  if (new URL(href).search)
    throw new Error(uiText('ストレージの保存先URLが不正です。', 'Invalid storage URL.'));

  const authURL = requireHttps(
    properties['http://tools.ietf.org/html/rfc6749#section-4.2'] ?? properties['auth-endpoint'],
  );
  const version = properties['http://remotestorage.io/spec/version'] ?? link.type;
  if (typeof version !== 'string' || !version)
    throw new Error(
      uiText(
        'remoteStorageの対応バージョンを確認できませんでした。',
        'Couldn’t verify the remoteStorage version.',
      ),
    );

  return { address, href: href.replace(/\/+$/, ''), authURL, storageApi: version, properties };
}

// remoteStorage では、入力されたアドレスから WebFinger で保存先と認証先を調べる。
async function discover(address: string): Promise<StorageInfo> {
  const match = /^([^@\s/]+)@([^@\s/]+)$/.exec(address);
  if (!match)
    throw new Error(
      uiText(
        'user@example.com の形式でストレージのアドレスを入力してください。',
        'Use an address like user@example.com.',
      ),
    );

  const origin = new URL(requireHttps(`https://${match[2]}`));
  if (origin.pathname !== '/' || origin.search)
    throw new Error(uiText('ストレージのアドレスが不正です。', 'Invalid storage address.'));

  const url = new URL('/.well-known/webfinger', origin);
  url.searchParams.set('resource', `acct:${address}`);
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Accept: 'application/jrd+json, application/json' },
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(NETWORK_TIMEOUT),
    });
  } catch {
    throw new Error(
      uiText(
        'ストレージの接続情報を取得できませんでした。アドレスと通信状態を確認してください。',
        'Couldn’t discover storage. Check the address and connection.',
      ),
    );
  }

  if (!response.ok)
    throw new Error(
      uiText(
        'ストレージの接続情報を取得できませんでした（{0}）。',
        'Storage discovery failed ({0}).',
        response.status,
      ),
    );

  const body = await response.text();
  if (body.length > 2_000_000)
    throw new Error(uiText('ストレージの接続情報が大きすぎます。', 'Storage profile too large.'));

  try {
    return parseStorageInfo(address, JSON.parse(body));
  } catch (error) {
    if (error instanceof SyntaxError)
      throw new Error(uiText('ストレージから不正な接続情報が返されました。', 'Invalid storage profile.'));
    throw error;
  }
}

async function authorize(info: StorageInfo): Promise<RemoteCredentials> {
  const redirect = webext().identity.getRedirectURL('remotestorage');
  // 認証後に返ってきた応答が今回の要求に対するものか、nonce で確認する。
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  const url = remoteAuthorizationURL(info, redirect, nonce);

  const callback = await deadline(
    webext().identity.launchWebAuthFlow({ url, interactive: true }),
    180_000,
    uiText('認証が時間切れになりました。もう一度接続してください。', 'Authorization timed out. Reconnect.'),
  );
  if (!callback) throw new Error(uiText('認証がキャンセルされました。', 'Authorization canceled.'));

  return { provider: 'remotestorage', ...info, ...parseAuthorizationResult(callback, redirect, nonce) };
}

function checkExpiry(account: RemoteCredentials, invalid = false) {
  if (invalid || (account.expiresAt && account.expiresAt <= Date.now()))
    throw new Error(
      uiText(
        'ストレージの認証が切れました。もう一度接続してください。',
        'Session expired. Reconnect to storage.',
      ),
    );
}

export const remoteStorage: CloudAdapter<'remotestorage'> = {
  id: 'remotestorage',
  // remoteStorage は利用者が指定したドメインに接続する。
  origins: ['https://*/*'],
  available: (_setup, canLogin) => canLogin,
  authorize: async (address) => authorize(await discover(address)),
  webTarget: discover,

  async refresh(account, { invalid }) {
    requireAccount(account, 'remotestorage');
    checkExpiry(account, invalid);
    return account;
  },

  async attach(rs, account) {
    requireAccount(account, 'remotestorage');
    requireHttps(account.href);
    checkExpiry(account);

    // 保存したトークンは利用者が認証した接続先だけに渡す。
    rs.setBackend('remotestorage');
    await rs.remote.configure({
      userAddress: account.address,
      href: account.href,
      storageApi: account.storageApi,
      token: account.token,
      properties: account.properties,
    });
  },
};
