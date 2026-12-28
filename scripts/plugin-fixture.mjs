import assert from 'node:assert/strict';
import { cp, readFile, symlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// 拡張だけのビルドも、設定検索のため5言語のガイドを参照する。
// 実際の接続設定は持ち込まず、依存ライブラリだけを共用する。
export async function preparePluginFixture(source, { full = false, exclude } = {}) {
  const inputs = [
    'src',
    'public',
    'scripts',
    'docs',
    ...(full ? ['web', 'mcp'] : ['web/guide']),
    'index.html',
    'package.json',
    'tsconfig.json',
    'LICENSE.txt',
    'ASSETS.md',
    'MAINTENANCE.md',
    'README.md',
  ];
  for (const file of inputs) {
    await cp(file, source(file), {
      recursive: true,
      filter: (path) => !exclude || resolve(path) !== resolve(exclude),
    });
  }
  await cp('truefav.config.example.json', source('truefav.config.json'));
  await symlink(
    resolve('node_modules'),
    source('node_modules'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );
}

// 登録形式が変わったときに、プラグインを外せていない試験を通さない。
export async function omitRegistrations(path, entries) {
  const text = await readFile(path, 'utf8');
  const remaining = new Set(entries);
  const lines = text.split('\n').filter((line) => !remaining.delete(line.trim()));
  assert.equal(remaining.size, 0, '登録箇所を確認してください ' + path);
  await writeFile(path, lines.join('\n'));
}
