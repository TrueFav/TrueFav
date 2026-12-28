import type { D1Database } from '@cloudflare/workers-types';
import type { McpRequest } from '../src/lib/mcp-request';
import { allowsRemoteOperation, type RemotePermission } from '../src/lib/mcp-remote-permissions';
import { reviewReasons, type ChangeResult as Report, type ReviewReason } from '../src/lib/mcp-results';

const retention = 7 * 86_400_000;
const validId = (id: unknown) =>
  typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id);

type ChangeResult = {
  requestId: string;
  status: Report['status'] | 'queued' | 'unknown';
  reason?: ReviewReason;
};
type RecordRow = {
  request_id: string;
  op: RemotePermission;
  status: ChangeResult['status'] | 'saving';
  reason: ReviewReason | null;
  fingerprint: string;
};

// 旧端末や通信断で結果が分からない場合は、削除されたことだけで反映済みにしない。
function result(row: RecordRow): ChangeResult {
  return {
    requestId: row.request_id,
    status: row.status === 'saving' ? 'unknown' : row.status,
    ...(row.status === 'review' && row.reason && { reason: row.reason }),
  };
}

// 端末からの自由記述やメモ本文を受け取らない。1回の受信数と同じ20件まで。
export function reports(body: string): Report[] | undefined {
  const input = JSON.parse(body);
  const rows = input?.results;
  if (!Array.isArray(rows) || !rows.length || rows.length > 20 || Object.keys(input).length !== 1) return;
  const ids = new Set<string>();
  for (const row of rows) {
    if (!row || !validId(row.requestId) || ids.has(row.requestId)) return;
    if (!['review', 'applied', 'dismissed'].includes(row.status)) return;
    if (row.status === 'review' ? !reviewReasons.includes(row.reason) : row.reason !== undefined) return;
    if (Object.keys(row).some((key) => !['requestId', 'status', 'reason'].includes(key))) return;
    ids.add(row.requestId);
  }
  return rows;
}

export async function reportResults(db: D1Database, connection: string, rows: Report[]) {
  const update = db.prepare(
    `UPDATE change_status SET status=?,reason=?
     WHERE connection=? AND request_id=? AND created>? AND status NOT IN ('applied','dismissed')
     AND (status<>? OR reason IS NOT ?)`,
  );
  const since = Date.now() - retention;
  // 登録のない旧依頼は記録しない。遅れて届いた保留通知で確定済みの結果を巻き戻さない。
  await db.batch(
    rows.map((row) => {
      const reason = row.status === 'review' ? row.reason : null;
      return update.bind(row.status, reason, connection, row.requestId, since, row.status, reason);
    }),
  );
}

export function removedWithoutReport(db: D1Database, connection: string, id: string) {
  return db
    .prepare(
      `UPDATE change_status SET status='unknown',reason=NULL
     WHERE connection=? AND request_id=? AND status IN ('saving','queued','review')`,
    )
    .bind(connection, id)
    .run();
}

export function expireResults(db: D1Database) {
  return db
    .prepare('DELETE FROM change_status WHERE created<=?')
    .bind(Date.now() - retention)
    .run();
}

// 識別子、短いメモ、再送キーを辞書照合できる形では保存しない。
export async function changeLog(db: D1Database, connection: string, grant: string, secret: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  async function digest(...values: unknown[]) {
    const body = JSON.stringify(['change-status-v1', connection, grant, ...values]);
    const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(body));
    return btoa(String.fromCharCode(...new Uint8Array(signature)));
  }
  const audience = await digest('audience');
  return {
    async status(requestId: string, allowed: RemotePermission[]): Promise<ChangeResult> {
      const unknown = { requestId, status: 'unknown' as const };
      if (!validId(requestId)) return unknown;
      const row = await db
        .prepare(
          'SELECT * FROM change_status WHERE connection=? AND audience=? AND request_id=? AND created>?',
        )
        .bind(connection, audience, requestId, Date.now() - retention)
        .first<RecordRow>();
      return row && allowsRemoteOperation(allowed, row.op) ? result(row) : unknown;
    },

    async enqueue(
      row: McpRequest,
      original: string | undefined,
      retryKey: string | undefined,
      save: () => Promise<void>,
      permission: RemotePermission,
    ): Promise<ChangeResult | 'mismatch'> {
      const { requestId, createdAt: _, ...payload } = row;
      // 転送上の形式は同じでも、チェック専用の許可から全文置換の結果を照会させない。
      const fingerprint = await digest('payload', { ...payload, op: permission }, original);
      const retry = retryKey ? await digest('retry', permission, retryKey) : null;
      const now = Date.now();
      const match = `connection=? AND audience=? AND created>? AND
        (retry_key=? OR (fingerprint=? AND
          (status IN ('queued','review') OR (status='saving' AND created>?))))`;
      // 保存の応答が失われた直後の二重送信を止める。応答不明のままでも、再送キーを
      // 指定しない新しい操作を7日間拒否し続けない。
      const params = [connection, audience, now - retention, retry, fingerprint, now - 120_000];
      // 同時に届く同じ操作にも、クラウドのファイルを作る前に1件だけ受付番号を割り振る。
      const [, found] = await db.batch<RecordRow>([
        db
          .prepare(
            `INSERT INTO change_status (connection, request_id, audience, op, fingerprint, retry_key, status, created)
           SELECT ?,?,?,?,?,?,'saving',? WHERE NOT EXISTS (SELECT 1 FROM change_status WHERE ${match})`,
          )
          .bind(connection, requestId, audience, permission, fingerprint, retry, now, ...params),
        db
          .prepare(
            `SELECT * FROM change_status WHERE ${match} ORDER BY retry_key IS ? DESC, rowid DESC LIMIT 1`,
          )
          .bind(...params, retry),
        db
          .prepare(
            `DELETE FROM change_status WHERE rowid IN
            (SELECT rowid FROM change_status WHERE connection=? ORDER BY created DESC, rowid DESC LIMIT -1 OFFSET 100)`,
          )
          .bind(connection),
      ]);
      const current = found.results[0];
      if (current.fingerprint !== fingerprint) return 'mismatch';
      if (current.request_id !== requestId) return result(current);

      // 通信が途切れた時は保存成功を推測しない。端末からの結果が先に届いても維持する。
      try {
        await save();
      } catch {
        // 送信自体が失敗したか、保存後の応答だけ失われたかは判断できない。
        // 発行済みの受付番号を返し、端末からの報告が届けば再照会できるようにする。
        return { requestId, status: 'unknown' };
      }
      await db
        .prepare(
          "UPDATE change_status SET status='queued' WHERE connection=? AND request_id=? AND status='saving'",
        )
        .bind(connection, requestId)
        .run();
      return { requestId, status: 'queued' };
    },
  };
}
