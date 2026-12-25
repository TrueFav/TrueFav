import type { FeedTransport } from '../social-feed';

export type BlueskySession = { token: string; refreshToken: string; did: string };
const base = 'https://bsky.social/xrpc/com.atproto.server.';

// アプリパスワードは初回だけ。アカウントの通常パスワードを受け付けない。
export async function blueskyLogin(send: FeedTransport, identifier: string, password: string) {
  if (!/^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(identifier) || !/^[a-z]{4}(?:-[a-z]{4}){3}$/.test(password))
    throw new Error('Invalid app password format');
  return readSession(
    await send({
      method: 'POST',
      url: base + 'createSession',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
    }),
  );
}

export async function blueskyRefresh(send: FeedTransport, previous: BlueskySession) {
  const next = readSession(await sessionOperation(send, previous.refreshToken, 'refreshSession'));
  if (next.did !== previous.did) throw new Error('Account changed');
  return next;
}

export async function blueskyLogout(send: FeedTransport, previous: BlueskySession) {
  await sessionOperation(send, previous.refreshToken, 'deleteSession');
}

function sessionOperation(send: FeedTransport, token: string, op: 'deleteSession' | 'refreshSession') {
  return send({
    method: 'POST',
    url: base + op,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: '{}',
  });
}
function readSession(reply: Awaited<ReturnType<FeedTransport>>): BlueskySession {
  if (reply.status !== 200) throw new Error('Check login');
  const { accessJwt, refreshJwt, did } = JSON.parse(reply.body);
  for (const value of [accessJwt, refreshJwt])
    if (typeof value !== 'string' || !/^[-.\w]{12,5500}$/.test(value)) throw new Error('Invalid session');
  if (typeof did !== 'string' || !did.startsWith('did:') || did.length > 400)
    throw new Error('Invalid account');
  return { token: accessJwt, refreshToken: refreshJwt, did };
}
