// インストール済みのCodexで、配布ZIPのデモ用MCPと接続する任意の試験。
// 一時設定と一時スレッドだけを使う。モデルへの質問や、利用者のライブラリへの接続は行わない。
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { once } from 'node:events';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const zip = resolve('release', 'TrueFav-MCP-' + version + '.zip');
const windows = process.platform === 'win32';
const codex = windows ? 'codex.exe' : 'codex';
const parent = resolve(tmpdir());
const folder = await mkdtemp(join(parent, 'truefav-client-'));
const home = join(folder, 'codex');
const dir = join(folder, 'demo');
const offline = 'http://127.0.0.1:1';
const env = {
  PATH: process.env.PATH,
  HOME: folder,
  USERPROFILE: folder,
  CODEX_HOME: home,
  TEMP: folder,
  TMP: folder,
  TMPDIR: folder,
  OPENAI_BASE_URL: offline + '/v1',
  HTTP_PROXY: offline,
  HTTPS_PROXY: offline,
};
if (windows) {
  env.SystemRoot = process.env.SystemRoot;
  env.PATHEXT = process.env.PATHEXT;
  env.LOCALAPPDATA = join(folder, 'local');
  env.APPDATA = join(folder, 'roaming');
}

async function exerciseClient() {
  const child = spawn(codex, ['app-server'], {
    cwd: dir,
    env,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const output = createInterface({ input: child.stdout });
  const pending = new Map();
  let id = 0;

  // クライアントから届く起動通知と、試験で送ったリクエストへの応答を区別する。
  function send(message) {
    child.stdin.write(JSON.stringify(message) + '\n');
  }
  function request(method, params) {
    const key = ++id;
    return new Promise((done, fail) => {
      const timer = setTimeout(() => fail(new Error(method + ' timed out')), 30000);
      pending.set(key, { done, fail, timer });
      send({ id: key, method, params });
    });
  }
  output.on('line', (line) => {
    const reply = JSON.parse(line);
    if (reply.method || !pending.has(reply.id)) return;
    const target = pending.get(reply.id);
    clearTimeout(target.timer);
    pending.delete(reply.id);
    if (reply.error) target.fail(new Error(reply.error.message));
    else target.done(reply.result);
  });
  output.once('close', () => {
    for (const { fail, timer } of pending.values()) {
      clearTimeout(timer);
      fail(new Error('Codex closed the connection'));
    }
  });

  try {
    await once(child, 'spawn');
    await request('initialize', {
      clientInfo: { name: 'truefav_qa', version },
      capabilities: { experimentalApi: true },
    });
    send({ method: 'initialized' });
    const start = await request('thread/start', {
      cwd: dir,
      ephemeral: true,
      sandbox: 'read-only',
      approvalPolicy: 'never',
    });
    const threadId = start.thread.id;
    const status = await request('mcpServerStatus/list', { threadId, serverName: 'truefav' });
    const server = status.data.find((row) => row.name === 'truefav');
    assert.ok(server, 'TrueFav is missing from the MCP catalog');
    // 先に検索を試すと、登録に失敗した場合も起動エラーの詳細を受け取れる。
    const result = await request('mcpServer/tool/call', {
      threadId,
      server: 'truefav',
      tool: 'search_bookmarks',
      arguments: { query: 'ネルドリップ' },
    });
    assert.ok(!result.isError);
    assert.ok(server.tools.search_bookmarks, 'Missing search_bookmarks');
    const card = result.structuredContent?.items?.[0];
    assert.equal(card?.id, 'demo-1');
    console.log(
      'PASS: Codex / TrueFav ' + version + ' / ' + Object.keys(server.tools).length + ' tools / ' + card.id,
    );
  } finally {
    child.stdin.end();
    if (child.exitCode === null && child.pid) {
      const timeout = setTimeout(() => child.kill(), 3000);
      await once(child, 'close');
      clearTimeout(timeout);
    }
    output.close();
  }
}

try {
  await mkdir(dir);
  await mkdir(home);
  const run = (command, args) =>
    execFileSync(command, args, { cwd: dir, env, encoding: 'utf8', windowsHide: true });
  if (windows) run('tar.exe', ['-xf', zip]);
  else run('unzip', ['-q', zip]);
  const config = run(process.execPath, ['mcp/server.mjs', '--demo', '--config', '--client', 'codex']);
  assert.ok(config.startsWith('[mcp_servers.truefav]'));
  await writeFile(join(home, 'config.toml'), '[analytics]\nenabled = false\n' + config, { flag: 'wx' });
  console.log(run(codex, ['--version']).trim());
  await exerciseClient();
} finally {
  // mkdtempで今回作ったディレクトリだけを片付ける。
  if (dirname(folder) === parent && folder.startsWith(join(parent, 'truefav-client-')))
    await rm(folder, { recursive: true, force: true, maxRetries: 4 });
}
