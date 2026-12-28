import { command, exclusive, requireEntry, send } from './mcp-remote-connection';

export type ApprovedAI = {
  target: string;
  host: string | null;
  createdAt: number;
  write: boolean | null;
};

function ticket(value: unknown): value is string {
  return typeof value === 'string' && value.length < 8192 && /^[\w-]+$/.test(value);
}

function valid(row: unknown): row is ApprovedAI {
  if (!row || typeof row !== 'object') return false;
  const { target, host, createdAt, write } = row as ApprovedAI;
  return (
    ticket(target) &&
    (host === null || (typeof host === 'string' && /^[\w.\-:\[\]]{1,260}$/.test(host))) &&
    Number.isSafeInteger(createdAt) &&
    createdAt > 0 &&
    Number.isFinite(new Date(createdAt).getTime()) &&
    (write === null || typeof write === 'boolean')
  );
}

// 表示要求があったときだけ問い合わせる。対象を示す値は画面の表示中だけ保持する。
export function listApprovedAI(key: string, cursor?: string) {
  return exclusive(async () => {
    const entry = await requireEntry(key, false);
    if (cursor !== undefined && !ticket(cursor)) throw new Error('Invalid grant page');
    if (!cursor && (await send(entry.origin, 'capabilities', '{}')).grantManagement !== true) return;
    const response = await command(entry, 'grants', JSON.stringify({ cursor }));
    const { grants, cursor: next } = response;
    if (
      !Array.isArray(grants) ||
      grants.length > 20 ||
      !grants.every(valid) ||
      (next !== undefined && !ticket(next))
    )
      throw new Error('Invalid grant list');
    return { grants, cursor: next };
  });
}

export function revokeApprovedAI(key: string, target: string) {
  return exclusive(async () => {
    if (!ticket(target)) throw new Error('Invalid grant');
    await command(await requireEntry(key, false), 'revoke-grant', JSON.stringify({ target }));
  });
}
