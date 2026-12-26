import { hasCaptureAdapter } from '../src/integrations/available.ts';
import { buildTargets } from './browser-targets.mjs';
import { buildPolicies } from './policies.mjs';
import { build as viteBuild } from 'vite';
import { build } from 'esbuild';
import { buildEmbed, widgetSandbox } from './build-embed.mjs';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { configureDrive, scopeDriveAdapter } from './drive-build.mjs';
import { publicConfig } from './public-config.ts';
import { guideDefines } from './guide-index.mjs';

// ビルドに含めてよいのは公開用の識別子だけ。秘密の値が混ざっていたら出力前に止める。
const { googleClientId, dropboxAppKey } = publicConfig(
  JSON.parse(await readFile('truefav.config.json', 'utf8')),
);

// 最初に拡張と Web 版で共用する一覧画面を作る。
await viteBuild({
  base: './',
  define: await guideDefines(),
  build: { target: ['chrome116', 'firefox140', 'safari17'], sourcemap: false },
  plugins: [
    { name: 'truefav-drive-file', enforce: 'pre', transform: scopeDriveAdapter },
    {
      // テスト用環境の動的コード生成を配布物に含めない。ブラウザ用の処理のみ使う。
      name: 'profile-browser-scheduling',
      enforce: 'pre',
      transform(source, id) {
        if (!id.replaceAll('\\', '/').endsWith('/fake-indexeddb/build/esm/lib/scheduling.js')) return;
        if (!source.includes('export const queueTask')) throw new Error('Review IndexedDB scheduling.');
        return 'export const queueTask = fn => globalThis.scheduler?.postTask ? scheduler.postTask(fn) : setTimeout(fn, 0);';
      },
    },
  ],
});

// PDF.js は一覧の初期表示に組み込まず、必要なときだけ同梱のモジュールを読む。
// 両方を同じ版からそのままコピーし、配布先に外部スクリプトの許可を求めない。
const pdfDir = 'node_modules/pdfjs-dist/legacy/build/';
await copyFile(pdfDir + 'pdf.min.mjs', 'dist/assets/pdf-reader.js');
await copyFile(pdfDir + 'pdf.worker.min.mjs', 'dist/assets/pdf-worker.js');

const manifest = JSON.parse(await readFile('dist/manifest.json', 'utf8'));
await buildEmbed(build, 'dist/embed.html');
manifest.sandbox = { pages: ['embed.html'] };
manifest.content_security_policy.sandbox = widgetSandbox;
// X は常時注入する宣言があるため、非同梱の版では宣言も除く。
if (!hasCaptureAdapter('x')) delete manifest.content_scripts;
configureDrive(manifest, googleClientId);
await writeFile('dist/manifest.json', JSON.stringify(manifest, null, 2) + '\n');

// 接続手順に記載する拡張 ID は、配布する拡張のキーから計算する。
const extensionId = createHash('sha256')
  .update(Buffer.from(manifest.key, 'base64'))
  .digest('hex')
  .slice(0, 32)
  .replace(/[0-9a-f]/g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
for (const file of ['dist/setup.html', 'dist/setup-en.html']) {
  const setup = await readFile(file, 'utf8');
  await writeFile(file, setup.replaceAll('{{EXTENSION_ID}}', extensionId));
}

// バックグラウンド、閲覧中のページ、保存の確認画面で動くスクリプトを別々に作る。
await build({
  entryPoints: ['src/background.ts'],
  bundle: true,
  format: 'iife',
  target: ['chrome116', 'firefox140', 'safari17'],
  outfile: 'dist/background.js',
});

await build({
  entryPoints: ['src/content/index.ts'],
  bundle: true,
  format: 'iife',
  target: ['chrome116', 'firefox140', 'safari17'],
  outfile: 'dist/content.js',
});

await build({
  entryPoints: ['src/ui/review.ts'],
  bundle: true,
  format: 'iife',
  target: ['chrome116', 'firefox140', 'safari17'],
  outfile: 'dist/review.js',
});

// Chrome専用の画面。Web版と共用のassetsに入れず、CSSも同じ名前で出力する。
await build({
  entryPoints: ['src/ui/side-panel.ts'],
  bundle: true,
  format: 'iife',
  target: 'chrome116',
  outfile: 'dist/side-panel.js',
});

await build({
  entryPoints: ['src/ui/quick-search.ts'],
  bundle: true,
  format: 'iife',
  target: 'chrome116',
  outfile: 'dist/quick-search.js',
});

await build({
  entryPoints: ['src/content/page-rail.ts'],
  bundle: true,
  format: 'iife',
  target: 'chrome116',
  outfile: 'dist/page-rail.js',
});

// remoteStorage が内部に含む webfinger.js と npm が別に入れた版は異なる場合がある。
// 利用条件の表示には、実際に同梱される版を使う。
const remoteDir = 'node_modules/remotestoragejs/release';
const remoteMap = JSON.parse(await readFile(remoteDir + '/remotestorage.js.map', 'utf8'));
const webfinger = remoteMap.sources.findIndex((path) => path.endsWith('/webfinger.js/dist/webfinger.cjs'));
const embeddedVersion = remoteMap.sourcesContent[webfinger]?.match(/webfinger\.js v([\d.]+)/)?.[1];
if (!embeddedVersion)
  throw new Error('Review the embedded webfinger.js notice after updating remoteStorage.');

const packages = [
  ['fake-indexeddb', 'LICENSE'],
  ['remotestoragejs', 'LICENSE'],
  ['papaparse', 'LICENSE'],
  ['pdfjs-dist', 'LICENSE'],
  ['tv4', 'LICENSE.txt'],
  ['webfinger.js', 'LICENSE'],
  ['vite', 'LICENSE.md'],
];
const notices = await Promise.all(
  packages.map(async ([name, license]) => {
    const pkg = JSON.parse(await readFile(`node_modules/${name}/package.json`, 'utf8'));
    let text = await readFile(`node_modules/${name}/${license}`, 'utf8');
    let label = `${name} ${pkg.version}`;
    if (name === 'fake-indexeddb') label += ' (browser-only scheduler substituted by TrueFav)';

    if (name === 'remotestoragejs')
      text += '\n' + (await readFile(remoteDir + '/remotestorage.js.LICENSE.txt', 'utf8'));
    if (name === 'webfinger.js') label = `webfinger.js ${embeddedVersion} (bundled with remotestoragejs)`;
    if (name === 'vite') {
      // 画面に含まれるのは modulepreload の補助コードだけなので、ビルド専用の依存関係は除く。
      label += ' (modulepreload polyfill)';
      text = text.split('\n# Licenses of bundled dependencies')[0];
    }

    return `${label}\n${'='.repeat(60)}\n${text.trimEnd()}\n`;
  }),
);

// ts-webp 0.1.7 は npm 配布物に MIT の本文を含まないため、同じ MIT 原文に作者を明記する。
const codec = JSON.parse(await readFile('node_modules/@stacksjs/ts-webp/package.json', 'utf8'));
if (codec.version !== '0.1.7' || codec.license !== 'MIT' || !codec.author.startsWith('Chris Breuer'))
  throw new Error('Review the ts-webp license before packaging.');
const [mit] = (await readFile('LICENSE.txt', 'utf8')).split(/\r?\n----\r?\n/);
notices.push(
  `${codec.name} ${codec.version} (https://github.com/stacksjs/ts-webp)\n` +
    '='.repeat(60) +
    '\n' +
    mit.trimEnd().replace(/^Copyright .*$/m, 'Copyright (c) Chris Breuer and ts-webp contributors') +
    '\n',
);

notices.push(
  'Simple Icons 16.41.0 (pixiv, YouTube, Niconico, Instagram, TikTok)\n' +
    '='.repeat(60) +
    '\nhttps://github.com/simple-icons/simple-icons/tree/16.41.0 (CC0-1.0)\n' +
    'Trademarks belong to their respective owners. See https://github.com/simple-icons/simple-icons/blob/16.41.0/DISCLAIMER.md\n',
);
await writeFile('dist/THIRD_PARTY_LICENSES.txt', notices.join('\n\n'));
console.log(`TrueFav extension ID: ${extensionId}`);
console.log(
  `Google Drive: ${googleClientId ? 'configured' : 'registration needed'} / Dropbox: ${dropboxAppKey ? 'configured' : 'registration needed'}`,
);

// 各ブラウザ向けにコピーする前に、共通の方針文書とライセンスをそろえる。
await buildPolicies(manifest.version);
await buildTargets();
