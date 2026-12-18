import { approveBatch, type BatchProgress } from './mcp-batch';
import { withMcpExport, verifyMcpSource, type ExportRecord, type Inbox } from './mcp-export';
import { commitMcpRequest } from './repository';
import { MAX_INBOX_BYTES, parseInbox, type McpRequest } from './mcp-request';

function active(entry: ExportRecord | undefined) {
  if (!entry || entry.state.paused || entry.state.unverified || entry.state.problem) return;
  return entry.inbox;
}

// 不完全な書き込みや別の受信箱の取り違えがあれば、途中の行も含めて適用しない。
async function pending(entry: ExportRecord, inbox: Inbox, prompt: boolean) {
  const handle = inbox.handle as FileSystemFileHandle & {
    queryPermission?(options: { mode: 'read' }): Promise<PermissionState>;
    requestPermission?(options: { mode: 'read' }): Promise<PermissionState>;
  };
  if (prompt && (await handle.queryPermission?.({ mode: 'read' })) === 'prompt')
    await handle.requestPermission?.({ mode: 'read' });
  const file = await handle.getFile();
  if (file.size > MAX_INBOX_BYTES) throw new Error('Invalid inbox size');
  const { header, rows } = parseInbox(new Uint8Array(await file.arrayBuffer()), new Set(inbox.done));
  if (header.key !== inbox.key || header.tag !== entry.state.tag) throw new Error('Wrong inbox');
  if (rows.length) await verifyMcpSource(entry);
  return rows;
}

export function inspectInbox(prompt = false) {
  return withMcpExport(async (entry) => {
    const inbox = active(entry);
    if (!entry || !inbox) return [];
    return pending(entry, inbox, prompt);
  });
}

export function decideMcpRequest(key: string, shown: McpRequest, approve: boolean, shareTag?: string) {
  return withMcpExport(async (entry) => {
    const inbox = active(entry);
    if (!entry || !inbox || key !== inbox.key) return 'conflict';
    // 同じ番号で内容が差し替えられた場合も、画面にない依頼は承認しない。
    const row = (await pending(entry, inbox, false)).find((v) => v.requestId === shown.requestId);
    if (!row || JSON.stringify(row) !== JSON.stringify(shown)) return 'conflict';
    return commitMcpRequest(key, row, approve ? 'approve' : 'dismiss', 'local', shareTag);
  });
}

export function approveInboxBatch(
  key: string,
  rows: readonly McpRequest[],
  progress?: BatchProgress,
  shareTags?: ReadonlyMap<string, string>,
) {
  return approveBatch(
    key,
    rows,
    'local',
    progress,
    (work) =>
      withMcpExport(async (entry) => {
        const inbox = active(entry);
        if (!entry || !inbox || key !== inbox.key) throw new Error('MCP inbox not active');
        // 共有ファイルの検証と受信箱全体の読み込みは選択件数にかかわらず一度だけ。
        const current = new Map((await pending(entry, inbox, false)).map((row) => [row.requestId, row]));
        await work({ read: (id) => current.get(id) });
      }),
    shareTags,
  );
}

// 自動反映を明示的に選んだ場合のみ。置換と競合は利用者の確認待ちのままにする。
export function receiveMcpRequests() {
  return withMcpExport(async (entry) => {
    const inbox = active(entry);
    if (!entry || !inbox) return;
    const rows = await pending(entry, inbox, false);
    let applied = 0;
    if (inbox.automatic) {
      for (const row of rows) {
        if (!inbox.allowed.includes(row.op) || row.op === 'replace') continue;
        if ((await commitMcpRequest(inbox.key, row, 'auto')) === 'applied') applied++;
        if (applied >= 50) break;
      }
    }
    return { applied, waiting: rows.length - applied };
  });
}
