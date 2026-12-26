import {
  blueskyLogin,
  blueskyRefresh,
  blueskyLogout,
  type BlueskySession,
} from '../integrations/bluesky/feed-login';
import {
  feeds,
  FeedHttpError,
  validateSource,
  type FeedSource,
  type FeedTransport,
} from '../integrations/social-feed';
import { getMeta, setMeta } from './repository-state';
import { inProfile } from './profile-context';
import { webext } from './extension';
import type { ShortLinkResolver } from './short-link';

export type Session = { token: string } | BlueskySession;
export type FeedDevice = {
  shortLinks?: ShortLinkResolver;
  send: FeedTransport;
  load(key: string): Promise<string>;
  store(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  periodic?(enabled?: boolean): Promise<boolean>;
  youtube?(): Promise<string>;
};

export function requireMain() {
  if (
    inProfile() ||
    (typeof history !== 'undefined' && history.state?.truefavOpenProfile) ||
    (typeof document !== 'undefined' && document.documentElement.dataset.demo === 'true') ||
    (typeof location !== 'undefined' && new URLSearchParams(location.search).get('demo') === '1')
  )
    throw Error('Main library only');
}

export async function webFeedRequest(r: Parameters<FeedTransport>[0]) {
  const permissions = webext()?.permissions;
  if (permissions && !(await permissions.contains({ origins: [new URL(r.url).origin + '/*'] })))
    throw Error('Host not allowed');
  const response = await fetch(r.url, {
    method: r.method,
    body: r.body,
    headers: r.headers,
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });
  const reader = response.body?.getReader();
  let body = '',
    size = 0;
  if (reader) {
    const decoder = new TextDecoder();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4_000_000) {
        await reader.cancel();
        throw Error('Response too large');
      }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
  }
  if (permissions && !(await permissions.contains({ origins: [new URL(r.url).origin + '/*'] })))
    throw Error('Host no longer allowed');
  return { body, status: response.status, link: response.headers.get('link') ?? undefined };
}

// ブラウザの自動取り込みは一覧を開いている間だけ。既存の端末別の鍵を使用する。
const credentialKey = (key: string) => 'truefav:feed-secret:' + key;
export const browserFeeds: FeedDevice = {
  send: webFeedRequest,
  async store(key, token) {
    await setMeta(credentialKey(key), { token });
  },
  async load(key) {
    return (await getMeta<{ token: string }>(credentialKey(key)))?.token ?? '';
  },
  async remove(key) {
    await setMeta(credentialKey(key), undefined);
  },
};
export async function firstSession(
  device: FeedDevice,
  source: FeedSource,
  account: string,
  secret: string,
): Promise<Session> {
  requireMain();
  const { origin } = validateSource(source);
  if (
    device === browserFeeds &&
    webext()?.permissions &&
    !(await webext().permissions.request({ origins: [origin + '/*'] }))
  )
    throw Error('Host not allowed');
  if (source.site === 'bluesky')
    return blueskyLogin(device.send, account.trim().replace(/^@/, ''), secret.trim());
  if (source.site === 'youtube' && device.youtube) return { token: await device.youtube() };
  return { token: secret.trim() };
}

export async function endSession(device: FeedDevice, session: Session) {
  if ('refreshToken' in session) await blueskyLogout(device.send, session).catch(() => {});
}

// セッション更新は取得時に一度だけ。SNSごとに決めた接続先以外にトークンを渡さない。
export async function readFeed(
  device: FeedDevice,
  source: FeedSource,
  session: Session,
  cursor?: string,
  renewed?: (newSession: Session) => Promise<void>,
) {
  requireMain();
  const plugin = feeds.find((f) => f.site === source.site);
  if (!plugin) throw Error('Unavailable feed');
  try {
    return await plugin.read(source, session.token, cursor, device.send);
  } catch (e) {
    if (
      source.site !== 'bluesky' ||
      !('refreshToken' in session) ||
      !(e instanceof FeedHttpError) ||
      ![400, 401].includes(e.status)
    )
      throw e;
    const next = await blueskyRefresh(device.send, session);
    await renewed?.(next);
    Object.assign(session, next);
    return plugin.read(source, next.token, cursor, device.send);
  }
}
