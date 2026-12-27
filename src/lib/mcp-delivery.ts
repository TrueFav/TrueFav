import { getMeta, setMeta } from './repository-state';
import { command, remoteKey, requireEntry, secret, type RemotePublisher } from './mcp-remote-connection';
import { resultsToReport, type ChangeReview, type ChangeResult } from './mcp-results';
import { inProfile } from './profile-context';

export type ReportBridge = (token: string, body: string) => Promise<{ status: number; body: string }>;
type DeliveryOptions = {
  supported: boolean;
  remove: (id: string) => Promise<unknown>;
  authorized?: () => Promise<boolean>;
  report?: ReportBridge;
  background?: boolean;
};

export function noticesChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent?.(new Event('truefav-ai-notices'));
}

// 必ず接続ロックの中で呼ぶ。変更と処理済み番号を保存した後の最新レコードを使う。
export async function markReceiveError(key: string) {
  if (inProfile()) return;
  const entry = await getMeta<RemotePublisher>(remoteKey);
  if (entry?.inbox.key !== key || entry.inbox.receiveFailed || inProfile()) return;
  entry.inbox.receiveFailed = true;
  await setMeta(remoteKey, entry);
  noticesChanged();
}

async function report(entry: RemotePublisher, results: ChangeResult[], options: DeliveryOptions) {
  const body = JSON.stringify({ results });
  if (options.report) {
    const response = await options.report(secret(entry.token), body);
    if (response.status !== 200 || JSON.parse(response.body)?.ok !== true)
      throw new Error('MCP result unavailable');
  } else {
    if (options.background) throw new Error('MCP result bridge unavailable');
    await command(entry, 'report', body);
  }
}

// 状態確認に対応する接続では、端末への保存 → 結果の確定 → 作業ファイル削除の順。
// 途中で切断したときは端末で同じ変更を行わず、結果の再送と後片付けだけを行う。
export async function finishDelivery(
  key: string,
  ids: string[],
  options: DeliveryOptions,
  waiting?: ChangeReview[],
) {
  const entry = await requireEntry(key);
  const canRun = async () =>
    !inProfile() && (!options.authorized || (await options.authorized())) && !inProfile();
  const inbox = entry.inbox;
  const last = inbox.reviews ?? [];
  const reviews = waiting?.map(
    (row) => last.find((r) => r.requestId === row.requestId && r.reason === row.reason) ?? row,
  );
  const changed = reviews && JSON.stringify(last) !== JSON.stringify(reviews);
  if (changed) {
    if (reviews.some((row) => !last.some((old) => old.requestId === row.requestId)))
      inbox.receivedAt = Date.now();
    inbox.reviews = reviews;
    if (!(await canRun())) return;
    await setMeta(remoteKey, entry);
  }
  if (changed || ids.length) noticesChanged();

  const outcomes = (inbox.outcomes ?? []).filter((r) => ids.includes(r.requestId));
  const results = resultsToReport(outcomes, reviews ?? []);
  const send = options.supported && results.length > 0;
  if (send) {
    if (!(await canRun())) return;
    await report(entry, results, options);
    for (const row of reviews ?? []) row.reported = true;
  }
  let failed = false;
  for (const id of ids) {
    if (!(await canRun())) return;
    try {
      await options.remove(id);
    } catch {
      failed = true;
    }
  }
  if (failed) throw new Error('MCP cleanup incomplete');
  if (!send && !outcomes.length && !inbox.receiveFailed) return;
  if (!(await canRun())) return;
  if (outcomes.length) inbox.outcomes = inbox.outcomes?.filter((r) => !ids.includes(r.requestId));
  const recovered = inbox.receiveFailed;
  delete inbox.receiveFailed;
  await setMeta(remoteKey, entry);
  if (recovered) noticesChanged();
}
