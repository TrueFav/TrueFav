import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider';

type Tickets = {
  seal(label: string, value: string): Promise<string>;
  open(label: string, value: string): Promise<string | undefined>;
};

const ticket = (value: unknown): value is string =>
  typeof value === 'string' && value.length < 8192 && /^[\w-]+$/.test(value);

// 認可時に確認した戻り先だけを識別に使う。登録名・コールバックのパス・認可IDは画面へ返さない。
function destination(uri?: string) {
  if (!uri) return null;
  try {
    const { protocol, host } = new URL(uri);
    return protocol === 'https:' || protocol === 'http:' ? host : null;
  } catch {
    return null;
  }
}

// 共有元の認証後だけ呼ぶ。別の共有の一覧や次ページ用の値を解除に使えないようにする。
export async function manageGrants(
  api: Pick<OAuthHelpers, 'listUserGrants' | 'revokeGrant'>,
  owner: string,
  action: 'grants' | 'revoke-grant',
  input: unknown,
  tickets: Tickets,
) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length > 1) return;
  const grantLabel = 'approved-ai:' + owner;
  const cursorLabel = 'approved-ai-page:' + owner;
  if (action === 'revoke-grant') {
    if (!('target' in input) || !ticket(input.target)) return;
    const grant = await tickets.open(grantLabel, input.target);
    if (!grant || !/^[\w-]{1,128}$/.test(grant)) return;
    await api.revokeGrant(grant, owner);
    return { ok: true };
  }
  let cursor: string | undefined;
  if (Object.keys(input).length) {
    if (!('cursor' in input) || !ticket(input.cursor)) return;
    cursor = await tickets.open(cursorLabel, input.cursor);
    if (!cursor) return;
  }
  const page = await api.listUserGrants(owner, { limit: 20, cursor });
  const now = Math.floor(Date.now() / 1000);
  const current = page.items.filter(
    (item) => item.userId === owner && (item.expiresAt === undefined || item.expiresAt > now),
  );
  current.sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
  const grants = await Promise.all(
    current.map(async (item) => ({
      target: await tickets.seal(grantLabel, item.id),
      host: destination(item.redirectUri),
      createdAt: item.createdAt * 1000,
      write: typeof item.metadata?.write === 'boolean' ? item.metadata.write : null,
    })),
  );
  return { ok: true, grants, ...(page.cursor && { cursor: await tickets.seal(cursorLabel, page.cursor) }) };
}
