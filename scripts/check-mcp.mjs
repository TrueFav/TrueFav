import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { demoCover } from '../src/ui/demo-cover.ts';
import { tsImport } from 'tsx/esm/api';

const { version, license } = JSON.parse(readFileSync('package.json', 'utf8'));
const work = mkdtempSync(join(tmpdir(), 'tf-mcp-check-'));
const win = process.platform === 'win32';
const archive = 'TrueFav-MCP-' + version;
const tgz = 'truefav-mcp-' + version + '.tgz';
const expected = readFileSync('release/' + archive + '-SHA256.txt', 'utf8');
const cwd = join(work, '単体 テスト');
mkdirSync(cwd);
for (const name of [archive + '.zip', tgz]) {
  const digest = createHash('sha256')
    .update(readFileSync('release/' + name))
    .digest('hex');
  assert.ok(expected.includes(digest + '  ' + name + '\n'));
  copyFileSync('release/' + name, join(work, name));
}

function run(file, args, input = '') {
  return execFileSync(file, args, {
    encoding: 'utf8',
    cwd,
    input,
    windowsHide: true,
    timeout: 30000,
    env: {
      ...process.env,
      npm_config_cache: join(work, 'cache'),
      npm_config_offline: 'true',
      npm_config_ignore_scripts: 'true',
      npm_config_audit: 'false',
      npm_config_fund: 'false',
    },
  }).trim();
}

if (win) run('tar.exe', ['-xf', '../' + archive + '.zip']);
else run('unzip', ['-q', '../' + archive + '.zip']);

// ZIP と npx に渡すパッケージの内容をバイト単位で照合する。
const files = (dir) => readdirSync(dir, { recursive: true }).sort();
const zipFiles = files(cwd);
run(win ? 'tar.exe' : 'tar', ['-xzf', '../' + tgz]);
const packaged = join(cwd, 'package');
assert.deepEqual(files(packaged), zipFiles);
const policies = ['', '.en', '.ko', '.zh-CN', '.zh-TW'].map((suffix) => `docs/privacy${suffix}.md`);
const originals = ['LICENSE.txt', 'ASSETS.md', ...policies];
const cardModules = [
  'src/integrations/phixiv/link.js',
  'src/integrations/phixiv/urls.js',
  'src/integrations/niconico/thumbnail.js',
  'src/integrations/x/permalink.js',
];
const directories = new Set(['mcp', 'src', 'src/lib', 'src/ui', 'src/integrations', 'docs']);
for (const name of cardModules) directories.add(name.slice(0, name.lastIndexOf('/')));
for (const name of zipFiles) {
  const path = name.replaceAll('\\', '/');
  if (directories.has(path)) continue;
  if (!originals.includes(path) && !cardModules.includes(path)) {
    assert.match(
      path,
      /^(?:README\.md|docs\/continuity\.md|package\.json|mcp\/(?:server\.mjs|library\.js)|src\/(?:lib|ui)\/[\w-]+\.js)$/,
    );
  }
  assert.ok(readFileSync(join(cwd, name)).equals(readFileSync(join(packaged, name))), name);
}

// 両方に古い許諾文やポリシーを入れてしまった場合も検出する。
const read = (name) => readFileSync(join(cwd, name), 'utf8');
// 辞書を分け直しても、配布版では同じ言語と文言を参照できる。
const { translations } = await tsImport('../src/lib/translations.ts', import.meta.url);
assert.equal(
  read('src/lib/translations.js'),
  'export const translations = ' + JSON.stringify(translations) + ';\n',
);
const metadata = JSON.parse(read('package.json'));
assert.equal(metadata.name, 'truefav-mcp');
assert.equal(metadata.version, version);
assert.equal(metadata.license, 'MIT');
assert.equal(metadata.license, license);
assert.ok(read('LICENSE.txt').includes('MIT License'));
assert.ok(read('LICENSE.txt').includes('Copyright (c) 2026 TrueFav contributors'));
assert.ok(read('LICENSE.txt').includes('ASSETS.md'));
for (const name of originals) {
  assert.ok(readFileSync(join(cwd, name)).equals(readFileSync(name)), name);
}

// 単体版では README がルートに移るので、同梱文書へのリンクも変わる。
const readme = read('README.md');
assert.equal(readme.split(/\r?\n/)[0], '# TrueFav MCP ' + version);
assert.ok(readme.includes(archive + '.zip'));
for (const name of [...originals, 'docs/continuity.md']) {
  assert.ok(readme.includes('](./' + name + ')'), name);
  assert.ok(read(name).includes(version), name);
}

const bin = resolve(cwd, 'mcp/server.mjs');
const cli = (...args) => run(process.execPath, [bin, ...args]);
assert.equal(cli('--version'), version);
const demo = JSON.parse(cli('--demo', '--check'));
assert.ok(demo.demo && demo.cards > 0);
assert.ok(!('images' in demo));
assert.equal(JSON.parse(cli('--demo', '--images', '--check')).images, 1);

const input = [
  {
    method: 'initialize',
    params: { protocolVersion: '2025-11-25', clientInfo: { name: 'test', version: '1' }, capabilities: {} },
  },
  { method: 'tools/list' },
  { method: 'tools/call', params: { name: 'search_bookmarks', arguments: { query: 'ネルドリップ' } } },
]
  .map((r, id) => JSON.stringify({ jsonrpc: '2.0', id, ...r }) + '\n')
  .join('');
const clients = ['codex', 'claude', 'claude-code', 'cursor', 'gemini', 'copilot', 'vscode'];
for (const client of clients) {
  assert.ok(readme.includes('--config --client ' + client + '`'), client);
  const config = cli('--demo', '--config', '--client', client);
  const entry =
    client === 'codex'
      ? { command: JSON.parse(config.split('\n')[1].slice(10)), args: JSON.parse(config.split('args = ')[1]) }
      : JSON.parse(config)[client === 'vscode' ? 'servers' : 'mcpServers'].truefav;
  if (client === 'vscode' || client === 'copilot') assert.equal(entry.type, 'stdio');
  if (client === 'copilot') assert.deepEqual(entry.tools, ['*']);
  assert.equal(entry.command, process.execPath);
  assert.deepEqual(entry.args, [bin, '--demo']);
  const [init, list, search] = run(entry.command, entry.args, input)
    .split('\n')
    .map((line) => JSON.parse(line).result);
  assert.equal(init.serverInfo.version, version);
  assert.equal(list.tools.length, 7);
  assert.equal(search.structuredContent.items[0].id, 'demo-1');
}

// 動画は本体だけに含める。MCP で個別に取り出せる静止画が現行版の表紙かを確認する。
const reel = JSON.parse(cli('--demo', '--images', '--query', '夕暮れの湖')).items[0];
assert.equal(reel.attachmentCount, 1);
const attachmentRequest = JSON.stringify({
  jsonrpc: '2.0',
  id: 3,
  method: 'tools/call',
  params: { name: 'get_attachment', arguments: { id: reel.id, index: 1 } },
});
const reply = run(process.execPath, [bin, '--demo', '--images'], input + attachmentRequest + '\n');
const image = JSON.parse(reply.split('\n').at(-1)).result.content.find((part) => part.type === 'image');
assert.equal(image.mimeType, 'image/webp');
assert.ok(image.data === demoCover, 'デモの表紙がソースと一致しません。');

const args = ['--offline', '--yes', '--package=../' + tgz, 'truefav-mcp', '--demo', '--check'];
const result = win ? run('cmd.exe', ['/d', '/c', 'npx.cmd', ...args]) : run('npx', args);
assert.deepEqual(JSON.parse(result), demo);
console.log(
  `ZIP, MIT license, assets, checksums, demo cover, stdio via ${clients.length} configurations and npx (empty offline cache) OK:`,
  demo.cards,
  'cards',
);
