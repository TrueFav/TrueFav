import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { tsImport } from 'tsx/esm/api';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (name) => readFileSync(resolve(root, name), 'utf8');
const { version, engines, license } = JSON.parse(read('package.json'));
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Expected a numeric release version');

// 本体と異なる条件で公開しないよう、npm の表示と許諾文を梱包前に照合する。
const licenseText = read('LICENSE.txt');
if (license !== 'MIT' || !licenseText.includes('MIT License') || !licenseText.includes('TrueFav ' + version))
  throw new Error('本体とMCPのバージョンとライセンスを確認してください。');

const stage = mkdtempSync(join(tmpdir(), 'truefav-mcp-'));
const release = join(root, 'release');
mkdirSync(release, { recursive: true });
const files = new Set();

function emit(name, text) {
  const dest = join(stage, name);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, text, 'utf8');
  files.add(name);
}

// library.ts から実際に参照するモジュールだけを配布する。
// フックを使う開発用の library.js はコピーせず、変換結果を同じ名前で出力する。
const visited = new Set();
const { translations } = await tsImport('../src/lib/translations.ts', import.meta.url);

// カードの読み取りで参照する変換処理だけを許可する。SNSの認証・取得処理は含めない。
const cardModules = new Set([
  'src/integrations/phixiv/link.ts',
  'src/integrations/phixiv/urls.ts',
  'src/integrations/niconico/thumbnail.ts',
  'src/integrations/x/permalink.ts',
]);

function compile(name) {
  if (visited.has(name)) return;
  if (!cardModules.has(name) && !/^(?:mcp\/library|src\/(?:lib\/[\w-]+|ui\/demo(?:-cover)?))\.ts$/.test(name))
    throw new Error('Unexpected dependency ' + name);
  visited.add(name);

  // 辞書は登録済みの訳文だけを1つにまとめる。プラグイン本体を配布対象に加えない。
  if (name === 'src/lib/translations.ts') {
    emit('src/lib/translations.js', 'export const translations = ' + JSON.stringify(translations) + ';\n');
    return;
  }

  const output = ts.transpileModule(read(name), {
    fileName: name,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      newLine: ts.NewLineKind.LineFeed,
    },
  });
  if (output.diagnostics?.length) throw new Error('Transpilation failed: ' + name);

  const js = addImportExtensions(name, output.outputText);
  emit(name.replace(/\.ts$/, '.js'), js);
}

function addImportExtensions(name, js) {
  // Node.js では相対パスに拡張子が必要。後ろから挿入すると、まだ処理して
  // いない import の文字位置がずれない。
  const imports = ts.preProcessFile(js, true, true).importedFiles;

  for (const dep of imports.toReversed()) {
    const spec = dep.fileName;
    if (spec.startsWith('node:')) continue;
    if (!/^\.\.?\//.test(spec)) throw new Error('Non-local dependency ' + spec);
    compile(posix.join(posix.dirname(name), spec + '.ts'));
    const end = dep.pos + 1 + spec.length;
    if (js.slice(dep.pos + 1, end) !== spec) throw new Error('Unexpected import location');
    js = js.slice(0, end) + '.js' + js.slice(end);
  }

  return js;
}

// 配布用の一時フォルダーに、起動処理と実行に必要なファイルを集める。
compile('mcp/library.ts');
const bin = 'mcp/server.mjs';
emit(bin, '#!/usr/bin/env node\n' + read(bin).replace(/\r\n/g, '\n'));
chmodSync(join(stage, bin), 0o755);

emit('README.md', read('mcp/README.md').replaceAll('](../', '](./'));
emit('LICENSE.txt', licenseText);
emit('ASSETS.md', read('ASSETS.md'));
for (const suffix of ['', '.en', '.ko', '.zh-CN', '.zh-TW']) {
  const name = `docs/privacy${suffix}.md`;
  emit(name, read(name));
}
emit(
  'docs/continuity.md',
  read('docs/continuity.md')
    .replace('](../mcp/README.md)', '](../README.md)')
    .replace('[対応する拡張版](browsers.md)', '対応する拡張版'),
);

emit(
  'package.json',
  JSON.stringify(
    {
      name: 'truefav-mcp',
      version,
      type: 'module',
      engines,
      license,
      description: 'Local TrueFav MCP server over stdio with read-only defaults and optional queued edits.',
      bin: { 'truefav-mcp': bin },
      files: ['mcp', 'src', 'docs', 'README.md', 'LICENSE.txt', 'ASSETS.md'],
    },
    null,
    2,
  ) + '\n',
);
const env = { cwd: stage, windowsHide: true, encoding: 'utf8' };
const win = process.platform === 'win32';

function runNpmPack() {
  const args = ['pack', '--offline', '--ignore-scripts', '--json'];
  const npm = process.env.npm_execpath;
  if (npm?.endsWith('npm-cli.js')) return execFileSync(process.execPath, [npm, ...args], env);
  if (win) return execFileSync('cmd.exe', ['/d', '/c', 'npm.cmd', ...args], env);
  return execFileSync('npm', args, env);
}

// ZIP と npm パッケージに同じファイルだけが入っていることを確認する。
const [pack] = JSON.parse(runNpmPack());
if (pack.files.length !== files.size || pack.files.some((f) => !files.has(f.path)))
  throw new Error('Unexpected npm contents');

const zip = 'TrueFav-MCP-' + version + '.zip';
if (win) execFileSync('tar.exe', ['-a', '-cf', zip, ...files], env);
else execFileSync('zip', ['-q', zip, ...files], env);

const checksums =
  [zip, pack.filename]
    .map((name) => {
      copyFileSync(join(stage, name), join(release, name));
      return (
        createHash('sha256')
          .update(readFileSync(join(release, name)))
          .digest('hex') +
        '  ' +
        name
      );
    })
    .join('\n') + '\n';
writeFileSync(join(release, 'TrueFav-MCP-' + version + '-SHA256.txt'), checksums);
writeFileSync(
  join(release, 'TrueFav-MCP-' + version + '-RELEASE.md'),
  read('mcp/RELEASE.md').replaceAll('{{version}}', version),
);
console.log(checksums);
