import { parseMcpRequest, type McpRequest } from './mcp-request';
import { commitMcpRequest } from './repository';

export type BatchResult = { applied: number; skipped: number; interrupted: boolean };
export type BatchProgress = (done: number, total: number) => void;

type Inbox = {
  read: (id: string) => McpRequest | undefined | Promise<McpRequest | undefined>;
  remove?: (id: string) => Promise<unknown>;
};

// 表示した選択内容だけを確定し、受信箱ごとのロック中に照合から処理済み記録までを行う。
export async function approveBatch(
  key: string,
  rows: readonly McpRequest[],
  source: 'local' | 'remote',
  progress: BatchProgress | undefined,
  withInbox: (work: (inbox: Inbox) => Promise<void>) => Promise<void>,
  shareTags?: ReadonlyMap<string, string>,
): Promise<BatchResult> {
  const result = { applied: 0, skipped: 0, interrupted: false };
  if (!rows.length) return result;
  try {
    if (rows.length > (source === 'remote' ? 20 : 30)) throw new Error('Too many requests');
    // ロックを待つ間に選択やタグの配列が変わっても、承認時の内容を引き継ぐ。
    const selected = rows.map(parseMcpRequest);
    // 本人が選んだ共有タグはAIの依頼と分け、照合時も依頼本文は変更しない。
    const tags = new Map(shareTags);
    const seen = new Set<string>();
    await withInbox(async (inbox) => {
      for (const shown of selected) {
        const id = shown.requestId;
        const row = shown.op !== 'replace' && !seen.has(id) ? await inbox.read(id) : undefined;
        seen.add(id);
        if (
          row &&
          row.op !== 'replace' &&
          JSON.stringify(row) === JSON.stringify(shown) &&
          (await commitMcpRequest(key, row, 'approve', source, tags.get(id))) === 'applied'
        ) {
          // 削除に失敗しても端末には反映済み。次回の依頼確認では削除だけを再試行する。
          result.applied++;
          await inbox.remove?.(id);
        } else result.skipped++;
        progress?.(result.applied + result.skipped, selected.length);
      }
    });
  } catch {
    // ファイルや接続を検証できなくなったら、残りの依頼は実行しない。
    result.interrupted = true;
  }
  return result;
}
