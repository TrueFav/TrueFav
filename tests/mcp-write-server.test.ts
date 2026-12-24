import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import test, { type TestContext } from 'node:test';
import 'fake-indexeddb/auto';
import { writeBackup } from '../src/lib/backup';
import { MAX_INBOX_BYTES, MAX_REQUEST_BYTES, parseInbox, parseMcpRequest } from '../src/lib/mcp-request';
import { removePosts, saveBookmark, saveNote, updateTags } from '../src/lib/repository';

const server = resolve('mcp/server.mjs');
const tag = 'AI用 検証';
const header = () =>
  JSON.stringify({ format: 'truefav-inbox', version: 1, key: crypto.randomUUID(), tag }) + '\n';
const line = (id: number, method: string, params: object) =>
  JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
const init = line(0, 'initialize', { protocolVersion: '2025-11-25' });
const call = (name: string, args: object) => ({ name, arguments: args });

test('受信箱の全行を照合し、重複・未完了・容量超過なら1行も取り込まない', () => {
  const request = {
    requestId: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    op: 'note',
    memo: '旅行',
  };
  const row = JSON.stringify(request) + '\n';
  const input = (rows: string) => new TextEncoder().encode(header() + rows);
  assert.deepEqual(parseInbox(input(row)).rows, [request]);
  assert.deepEqual(parseInbox(input(row), new Set([request.requestId])).rows, []);
  assert.throws(() => parseInbox(input(row + row)), /Duplicate/);
  assert.throws(() => parseInbox(input(row + row.trimEnd())), /Incomplete/);
  assert.throws(() => parseInbox(input(row + '\n')), /Invalid inbox line/);
  assert.throws(() => parseInbox(input('あ'.repeat(MAX_REQUEST_BYTES / 2) + '\n')), /Invalid inbox line/);
  assert.throws(() => parseInbox(new Uint8Array(MAX_INBOX_BYTES + 1)), /Invalid inbox size/);
});

function run(args: string[], input = '') {
  const result = spawnSync(process.execPath, [server, ...args], {
    input,
    encoding: 'utf8',
    timeout: 20000,
    windowsHide: true,
    cwd: tmpdir(),
  });
  if (result.error) throw result.error;
  return result;
}

function request(args: string[], ...calls: object[]) {
  const input =
    init + line(1, 'tools/list', {}) + calls.map((params, i) => line(i + 2, 'tools/call', params)).join('');
  const result = run(args, input);
  assert.equal(result.status, 0, result.stderr);
  const [, list, ...replies] = result.stdout
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s));
  assert.equal(replies.length, calls.length);
  return { tools: list.result.tools as { name: string; annotations: { readOnlyHint: boolean } }[], replies };
}

async function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'truefav-mcp-write-'));
  const file = join(dir, '共有.jsonl');
  const inbox = join(dir, '依頼用.jsonl');
  const ids: string[] = [];
  t.after(async () => {
    await removePosts(ids);
    unlinkSync(inbox);
    unlinkSync(file);
    rmdirSync(dir);
  });

  const item = async (title: string) =>
    saveBookmark(
      {
        title,
        text: '',
        memo: '非公開のメモ',
        tags: [tag],
        url: 'https://shared.example/' + crypto.randomUUID(),
      },
      'new',
    );
  const page = await item('公開カード');
  const hidden = await item('共有タグなし');
  const note = await saveNote({ title: '星空のメモ', memo: '望遠鏡で月を見たい', tags: [tag] });
  ids.push(page.id, hidden.id, note.id);
  await updateTags([hidden.id], ['非共有']);

  async function snapshot() {
    const parts: Blob[] = [];
    await writeBackup(async (chunk) => {
      parts.push(chunk);
    });
    writeFileSync(file, await new Blob(parts).text());
  }
  await snapshot();
  const start = header();
  writeFileSync(inbox, start);
  const read = ['--file', file, '--tag', tag, '--follow'];
  const write = [...read, '--inbox', inbox];
  return { file, inbox, page, hidden, note, start, read, write, snapshot };
}

test('メモの置き換えは画像リンクの個別許可でメモも見える作品に限る', async (t) => {
  const { inbox, start, write, snapshot } = await fixture(t);
  const { id } = await saveBookmark(
    {
      url: 'https://www.pixiv.net/artworks/246810',
      title: '架空の作品',
      text: '',
      memo: '個人メモ',
      tags: [tag],
    },
    'new',
  );
  t.after(() => removePosts([id]));
  await snapshot();
  const edit = call('replace_memo', { id, memo: '差し替え' });
  const options = [...write, '--memos', '--allow-replace', '--phixiv'];
  assert.equal(request(options, edit).replies[0].result.isError, true);
  assert.equal(readFileSync(inbox, 'utf8'), start);
  const result = request([...options, '--phixiv-work', '246810'], edit).replies[0].result;
  assert.equal(result.structuredContent.status, 'queued');
});

test('MCPの書き込みは許可した操作だけ専用ファイルに依頼し、共有元を変更しない', async (t) => {
  const { file, inbox, page, hidden, note, start, read, write } = await fixture(t);
  const source = readFileSync(file, 'utf8');
  const { id } = page;
  const add = call('create_note', { title: '旅行', memo: '山歩き\n次は海へ', tags: ['旅', '旅'] });
  const normal = request(read, add, call('get_bookmark', { id: note.id }));
  assert.ok(normal.tools.every((entry) => entry.annotations.readOnlyHint));
  assert.equal(normal.replies[0].error.code, -32602);
  assert.equal(normal.replies[1].result.isError, true);
  const limited = request(
    [...write, '--allow-tags'],
    add,
    call('add_tags', { id: hidden.id, tags: ['秘密'] }),
  );
  assert.deepEqual(
    limited.tools.filter((entry) => !entry.annotations.readOnlyHint).map((entry) => entry.name),
    ['add_tags'],
  );
  assert.equal(limited.replies[0].error.code, -32602);
  assert.equal(limited.replies[1].result.isError, true);
  assert.equal(readFileSync(inbox, 'utf8'), start);

  const args = [...write, '--memos', '--allow-create', '--allow-tags', '--allow-append', '--allow-replace'];
  const config = run([...args, '--client', 'claude', '--config']);
  assert.equal(config.status, 0, config.stderr);
  const command = JSON.parse(config.stdout).mcpServers.truefav;
  for (const client of ['claude-code', 'cursor', 'gemini']) {
    const other = run([...args, '--client', client, '--config']);
    assert.equal(other.status, 0, other.stderr);
    assert.deepEqual(JSON.parse(other.stdout).mcpServers.truefav, command);
  }
  const checked = JSON.parse(run([...command.args.slice(1), '--check']).stdout);
  assert.deepEqual(checked.writeTools, [
    'create_bookmark',
    'create_note',
    'add_tags',
    'append_memo',
    'replace_memo',
  ]);
  const { replies } = request(
    command.args.slice(1),
    call('create_bookmark', { url: 'https://travel.example/path', tags: ['旅行'] }),
    add,
    call('add_tags', { id, tags: ['調査'] }),
    call('append_memo', { id, memo: '補足' }),
    call('replace_memo', { id, memo: '新しい文章' }),
    call('get_bookmark', { id: note.id }),
    call('list_sources', {}),
    call('search_bookmarks', { query: '望遠鏡' }),
  );
  const rows = readFileSync(inbox, 'utf8').trimEnd().split('\n');
  assert.equal(rows.shift() + '\n', start);
  const requests = rows.map((row) => parseMcpRequest(JSON.parse(row)));
  assert.deepEqual(
    requests.map((r) => r.op),
    ['bookmark', 'note', 'tags', 'append', 'replace'],
  );
  assert.equal(new Set(requests.map((r) => r.requestId)).size, 5);
  for (const [i, change] of requests.entries()) {
    const result = replies[i].result.structuredContent;
    assert.equal(result.status, 'queued');
    assert.equal(result.requestId, change.requestId);
    assert.doesNotMatch(JSON.stringify(result), /非公開のメモ/);
    if ('id' in change) {
      assert.equal(change.id, id);
      assert.equal(change.base, page.updatedAt);
    }
    if (change.op === 'replace') assert.match(result.message, /承認/);
    if (change.op === 'note') {
      assert.equal(change.memo, '山歩き\n次は海へ');
      assert.deepEqual(change.tags, ['旅']);
    }
  }
  const detail = replies[5].result.structuredContent;
  assert.equal(detail.note, true);
  assert.equal(detail.memo, note.memo);
  assert.equal('url' in detail, false);
  assert.equal(replies[7].result.structuredContent.items[0].id, note.id);
  assert.doesNotMatch(JSON.stringify(replies.slice(5)), /notes\.truefav\.invalid/);
  assert.equal(readFileSync(file, 'utf8'), source);
});

test('MCP依頼では権限・対象の版・保存先を引数で上書きできず、削除や不正URLも通さない', async (t) => {
  const {
    write,
    start,
    inbox,
    page: { id },
    note,
  } = await fixture(t);
  const { replies } = request(
    [...write, '--allow-create', '--allow-tags', '--allow-append'],
    call('delete_bookmark', { id }),
    call('replace_memo', { id, memo: '上書き' }),
    call('create_bookmark', { url: 'file:///tmp/test' }),
    call('create_bookmark', { url: 'https://me:secret@example.org/' }),
    call('create_bookmark', { url: note.url }),
    call('create_note', { memo: 'a'.repeat(20001) }),
    call('create_note', { memo: '内容', inbox: 'other.jsonl' }),
    call('add_tags', { id, tags: [''] }),
    call('add_tags', { id, tags: ['秘密'], base: '2000-01-01T00:00:00.000Z' }),
    call('append_memo', { id: note.id, memo: '非公開カードへの操作' }),
    call('append_memo', { id, memo: '内容', op: 'replace' }),
  );
  assert.equal(replies[0].error.code, -32602);
  assert.equal(replies[1].error.code, -32602);
  assert.ok(replies.slice(2).every((r) => r.result.isError));
  assert.equal(readFileSync(inbox, 'utf8'), start);
});

test('書き込み設定はタグと依頼先の確認が必要で、通常の共有データやリンクに追記できない', async (t) => {
  const { file, inbox, start, read, write } = await fixture(t);
  const source = readFileSync(file, 'utf8');
  for (const flags of [
    ['--demo', '--inbox', inbox, '--allow-create'],
    [...read, '--allow-tags'],
    [...write],
    [...write, '--allow-replace'],
    [...write, '--tag', '追加', '--allow-create'],
    [...read, '--inbox', file, '--allow-tags'],
    [...write, '--inbox', inbox, '--allow-append'],
  ])
    assert.equal(run([...flags, '--config']).status, 2);

  const args = [...write, '--allow-create', '--check'];
  for (const bad of ['', source, start.replace(tag, '別のタグ'), start + '{"op":', start + '{}\n']) {
    writeFileSync(inbox, bad);
    assert.equal(run(args).status, 1);
    assert.equal(readFileSync(inbox, 'utf8'), bad);
  }
  const alias = inbox + '.link.jsonl';
  writeFileSync(inbox, start);
  try {
    symlinkSync(inbox, alias);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EPERM') return;
    throw e;
  }
  try {
    assert.equal(run([...read, '--inbox', alias, '--allow-create', '--check']).status, 1);
  } finally {
    unlinkSync(alias);
  }
});

test('起動後に共有を外したカードや、同じ場所に作り直した依頼先には書き込まない', async (t) => {
  const { write, inbox, start, page, snapshot } = await fixture(t);
  const child = spawn(process.execPath, [server, ...write, '--allow-append', '--allow-create'], {
    windowsHide: true,
    timeout: 15000,
    cwd: tmpdir(),
  });
  const closed = once(child, 'close');
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  async function next(input: string) {
    child.stdin.write(input);
    const reply = await lines.next();
    assert.ok(!reply.done);
    return JSON.parse(reply.value).result;
  }
  try {
    await next(init);
    const { id } = page;
    assert.equal((await next(line(1, 'tools/call', call('get_bookmark', { id })))).isError, false);
    await updateTags([id], []);
    await snapshot();
    assert.equal(
      (await next(line(2, 'tools/call', call('append_memo', { id, memo: '追記' })))).isError,
      true,
    );
    assert.equal(readFileSync(inbox, 'utf8'), start);
    const replaced = header();
    writeFileSync(inbox, replaced);
    assert.equal((await next(line(3, 'tools/call', call('create_note', { memo: '追記' })))).isError, true);
    assert.equal(readFileSync(inbox, 'utf8'), replaced);
  } finally {
    child.stdin.end();
    await closed;
  }
});
