import metadata from './package.json' with { type: 'json' };
import { sharingExpiresAt, type ShareDays } from '../src/lib/mcp-duration';
import type { RemoteScope } from '../src/lib/mcp-remote-index';

// Webアプリの配布とは独立して、実際にビルドしたWorkerの版を示す。
export const serverInfo = { name: 'truefav-remote', version: metadata.version };
export type Published = { updatedAt: number; shareDays: ShareDays };
type Definition = { name: string; inputSchema: { properties: object } };

// カードの内容と統計値は含めない。同じ操作・説明・入力形式なら同じ値になる。
export async function toolRevision(tools: readonly Definition[]) {
  const bytes = new TextEncoder().encode(JSON.stringify(tools));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function toolInfo(tools: readonly Definition[], scope: RemoteScope, published?: Published) {
  const { source } = scope;
  // 以前の共有元を推定しない。時刻はカードの保存日時ではなく、サーバーでの送信確定時刻を使う。
  return {
    serverVersion: serverInfo.version,
    toolRevision: await toolRevision(tools),
    availableTools: tools.map((tool) => tool.name),
    toolInputs: Object.fromEntries(
      tools.map((tool) => [tool.name, Object.keys(tool.inputSchema.properties)]),
    ),
    sharing: {
      source: source ?? 'unknown',
      updatedAt: published ? new Date(published.updatedAt).toISOString() : null,
      expiresAt: published ? new Date(sharingExpiresAt(published)).toISOString() : null,
    },
  };
}
