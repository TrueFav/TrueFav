// 同梱内容を入れ替えた拡張を、通常のソースや dist を変更せず試験する。
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const staging = await mkdtemp(join(tmpdir(), 'truefav-modules-build-'));
const source = (name) => join(staging, name);

async function insertAfter(file, marker, extra) {
  const text = await readFile(source(file), 'utf8');
  if (!text.includes(marker)) throw new Error('登録箇所を確認してください ' + file);
  await writeFile(source(file), text.replace(marker, marker + '\n' + extra));
}

async function omit(file, entries) {
  let text = await readFile(source(file), 'utf8');
  for (const entry of entries) {
    const edited = text
      .split('\n')
      .filter((line) => line.trim() !== entry)
      .join('\n');
    if (text === edited) throw new Error('登録箇所を確認してください ' + file + ' ' + entry);
    text = edited;
  }
  await writeFile(source(file), text);
}

try {
  // この試験には実際のクラウド用IDも保存データも不要。
  for (const file of [
    'src',
    'public',
    'scripts',
    'docs',
    'index.html',
    'package.json',
    'tsconfig.json',
    'LICENSE.txt',
    'ASSETS.md',
    'MAINTENANCE.md',
    'README.md',
  ])
    await cp(file, source(file), { recursive: true });

  await cp('truefav.config.example.json', source('truefav.config.json'));
  await symlink(
    resolve('node_modules'),
    source('node_modules'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );

  await omit('src/integrations/capture.ts', [
    "import { startCapture } from './x/capture';",
    'x: startCapture,',
    "import { tiktok } from './tiktok/capture';",
    'tiktok,',
  ]);
  // 投稿の形式は残し、埋め込み表示だけを外した場合も標準のカードに戻せる。
  await omit('src/integrations/presentation/index.ts', [
    "import { instagram } from '../instagram/presentation';",
    'instagram,',
    "import { tiktok } from '../tiktok/presentation';",
    'tiktok,',
  ]);
  await omit('src/integrations/translations.ts', [
    "import { instagramMessages } from './instagram/translations';",
    'instagramMessages,',
  ]);
  // 移行元と自動判定を入れ替える。TrueFav本体の復元処理には手を加えない。
  const migrations = 'src/integrations/migrations/';
  await omit(migrations + 'index.ts', ["import { keep } from './keep';", 'keep,']);
  await insertAfter(
    migrations + 'index.ts',
    "import { enex } from './enex';",
    "import { example } from './example';",
  );
  await insertAfter(migrations + 'index.ts', 'const readers = {', '  example,');
  const catalog = JSON.parse(await readFile(source(migrations + 'catalog.json'), 'utf8'));
  const entries = catalog.filter(({ id }) => id !== 'keep');
  entries.push({ id: 'example', name: 'Example', format: 'EXAMPLE' });
  await writeFile(source(migrations + 'catalog.json'), JSON.stringify(entries));

  // ひな形をそのまま登録して、従来のサイトと同じ手順で追加できるか確かめる。
  await insertAfter(
    'src/lib/social.ts',
    "import { uiText } from './i18n';",
    "import { exampleFormat } from './example-site';",
  );
  await insertAfter('src/lib/social.ts', 'const formats = {', '  example: exampleFormat,');
  await insertAfter(
    'src/integrations/capture.ts',
    "import { pixiv } from './pixiv/capture';",
    "import { example } from './example/capture';",
  );
  await insertAfter(
    'src/integrations/capture.ts',
    'export const captureAdapters: Partial<Record<SocialNetwork, CaptureAdapter>> = {',
    '  example,',
  );
  await insertAfter(
    'src/integrations/capture-descriptions.ts',
    'export const socialDescriptions: Record<CaptureService, () => string> = {',
    "  example: () => uiText('試験用の投稿URLと保存操作を記録します。', 'Save example posts.'),",
  );

  await writeFile(
    source('src/integrations/example/translations.ts'),
    "export const exampleMessages = { 'Save example posts.': ['예시 게시물을 저장합니다.', '保存示例帖子。', '儲存範例貼文。'] } as const;\n",
  );
  await insertAfter(
    'src/integrations/translations.ts',
    "import { pixivMessages } from './pixiv/translations';",
    "import { exampleMessages } from './example/translations';",
  );
  await insertAfter(
    'src/integrations/translations.ts',
    'export const integrationTranslations = {',
    '  exampleMessages,',
  );

  await omit('src/integrations/cloud/index.ts', ["import { dropbox } from './dropbox';", 'dropbox,']);
  await writeFile(
    source('src/integrations/features/index.ts'),
    [
      "import type { FeatureList } from './library';",
      "import { createSourceSummary } from './example';",
      'export const libraryFeatures: FeatureList = { sources: createSourceSummary };',
    ].join('\n'),
  );

  // 自動処理と本文取得・検索を外し、標準カードとJSON入出力だけを残す。
  // 本体の手動JSONL、過去の履歴や共有設定の管理は登録表を空にしても動く。
  for (const [directory, type, contract, name] of [
    ['articles', 'ArticleModules', 'contract', 'articles'],
    ['automation', 'Automations', 'contract', 'automations'],
    ['layouts', 'LayoutList', 'switch', 'cardLayouts'],
  ]) {
    await writeFile(
      source('src/integrations/' + directory + '/index.ts'),
      `import type { ${type} } from './${contract}';\nexport const ${name}: ${type} = {};\n`,
    );
  }
  await omit('src/ui/style.css', ["@import url('./styles/compact.css');"]);
  await writeFile(
    source('src/integrations/formats/index.ts'),
    [
      "import type { TransferFormat } from './format';",
      "import { jsonFormat } from './json';",
      'export const transferFormats: readonly TransferFormat[] = [jsonFormat];',
    ].join('\n'),
  );

  const run = (...args) => execFileSync(process.execPath, args, { cwd: staging, stdio: 'inherit' });
  run('node_modules/typescript/bin/tsc', '--noEmit');
  run(
    '--import',
    'tsx',
    '--input-type=module',
    '--eval',
    [
      "import assert from 'node:assert/strict';",
      "import { translations } from './src/lib/translations.ts';",
      "assert.equal(translations['Save example posts.'][0], '예시 게시물을 저장합니다.');",
      "assert.equal(translations['Play reel'], undefined);",
    ].join('\n'),
  );
  run('--import', 'tsx', 'scripts/build.mjs');
  run('--import', 'tsx', 'scripts/check-browsers.mjs');

  // 既存の配布物を上書きしないよう、毎回新しい出力先を用意する。
  await mkdir('test-results', { recursive: true });
  const out = await mkdtemp('test-results/modules-');
  await cp(source('dist'), out, { recursive: true });
  console.log('node scripts/browser-modules-check.mjs ' + out);
  console.log('node scripts/browser-automation-check.mjs ' + out);
} finally {
  // mkdtemp で作成した今回の一時フォルダーだけを片付ける。外部の依存先は残す。
  await rm(staging, { recursive: true, force: true });
}
