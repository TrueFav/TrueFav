import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import 'fake-indexeddb/auto';
import { handleMcp } from '../remote/protocol';
import metadata from '../remote/package.json' with { type: 'json' };
import type { RemoteScope } from '../src/lib/mcp-remote-index';

type Definition = { name: string; inputSchema: { properties: object; required: string[] } };
const readNames = ['search_bookmarks', 'get_bookmark', 'list_tags', 'list_sources', 'get_statistics'];
const optional = ['bookmark', 'note', 'tags', 'append'] as const;
const writes = {
  bookmark: 'create_bookmark',
  note: 'create_note',
  tags: 'add_tags',
  append: 'append_memo',
  check: 'set_checklist_item',
  replace: 'replace_memo',
};

function connect(scope: RemoteScope, write: boolean, version = 1) {
  const details = { articles: true, fullMemos: scope.memos };
  const index =
    version === 1
      ? { items: [] }
      : version === 2
        ? { items: [], details, parts: [] }
        : { details, pages: [] };
  const store: Parameters<typeof handleMcp>[1] = {
    read: async () => JSON.stringify({ version, scope, ...index }),
    readPages: async () => new Map(),
    readVersions: { issue: async () => assert.fail(), verify: async () => assert.fail() },
    changeLog: async () => ({ status: async () => assert.fail(), enqueue: async () => assert.fail() }),
    enqueue: async () => assert.fail(),
  };
  return async (method: string, params: object = {}) => {
    const req = new Request('https://worker.example/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    const reply = await (await handleMcp(req, store, write)).json();
    assert.ok(reply.result, JSON.stringify(reply.error));
    return reply.result;
  };
}

async function discover(scope: RemoteScope, write: boolean, version: number) {
  const rpc = connect(scope, write, version);
  const { tools }: { tools: Definition[] } = await rpc('tools/list');
  const { structuredContent: stats } = await rpc('tools/call', { name: 'get_statistics' });
  assert.equal(stats.serverVersion, metadata.version);
  assert.deepEqual(
    stats.availableTools,
    tools.map((t) => t.name),
  );
  assert.deepEqual(
    stats.toolInputs,
    Object.fromEntries(tools.map((t) => [t.name, Object.keys(t.inputSchema.properties)])),
  );
  assert.equal(stats.toolRevision, createHash('sha256').update(JSON.stringify(tools)).digest('hex'));
  return { tools, stats };
}

test('AIに示す操作と入力欄は、共有3形式・書き込み許可・接続の権限の組み合わせで常に一致する', async () => {
  const revisions = new Set<string>();
  for (const version of [1, 2, 3]) {
    for (const write of [true, false]) {
      for (const memos of [false, true]) {
        for (const mode of [undefined, 'check', 'replace'] as const) {
          if (mode && !memos) continue;
          for (let mask = 0; mask < 16; mask++) {
            const allowed: RemoteScope['allowed'] = optional.filter((_, i) => mask & (1 << i));
            if (mode) allowed.push(mode);
            const { tools, stats } = await discover(
              { tag: '共有', memos, files: false, allowed },
              write,
              version,
            );
            const names = [...readNames];
            if (write && allowed.length) {
              names.push(...allowed.map((op) => writes[op]), 'get_change_status');
              if (mode === 'replace') names.push('set_checklist_item');
            }
            assert.deepEqual([...stats.availableTools].sort(), names.sort());
            for (const tool of tools) {
              if (['replace_memo', 'set_checklist_item'].includes(tool.name))
                assert.ok(tool.inputSchema.required.includes('readVersion'));
            }
            revisions.add(stats.toolRevision);
          }
        }
      }
    }
  }
  // 説明・入力・権限別の定義を変更したら、サーバーの版と検証値を一緒に更新する。
  const combined = createHash('sha256')
    .update([...revisions].sort().join('\n'))
    .digest('hex');
  assert.deepEqual(
    [metadata.version, combined],
    ['0.28.2', '952774d9a208d994e74afc177a40279428c5ebc7937f8731440a1d8a1d21bf29'],
  );
});

test('10操作を記憶したAIと再取得後の差を診断できる。共有元やマイタグは操作の版に影響しない', async () => {
  const scope: RemoteScope = { tag: 'sample', files: false, memos: true, allowed: [...optional, 'replace'] };
  const init = await connect(scope, true)('initialize', { protocolVersion: '2025-06-18' });
  assert.equal(init.serverInfo.version, metadata.version);
  const { stats } = await discover(scope, true, 2);
  assert.equal(stats.availableTools.length, 12);
  const cached = new Set([
    ...readNames,
    'create_bookmark',
    'create_note',
    'add_tags',
    'append_memo',
    'replace_memo',
  ]);
  assert.deepEqual(stats.availableTools.filter((n: string) => !cached.has(n)).sort(), [
    'get_change_status',
    'set_checklist_item',
  ]);
  assert.ok(stats.toolInputs.replace_memo.includes('readVersion'));
  assert.deepEqual(stats.sharing, { source: 'unknown', updatedAt: null, expiresAt: null });
  const moved = await discover({ ...scope, tag: '非公開の名称', source: 'chrome' }, true, 2);
  assert.equal(stats.toolRevision, moved.stats.toolRevision);
  assert.equal(moved.stats.sharing.source, 'chrome');
  assert.ok(!JSON.stringify(moved.stats).includes('非公開の名称'));
  const limited = await discover(scope, false, 2);
  assert.notEqual(limited.stats.toolRevision, stats.toolRevision);
});
