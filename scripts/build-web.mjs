// Web 版の公開先には画面に必要なものだけを出す。拡張専用のファイルや設定は含めない。

import { mkdir, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { publicBase, withMetadata } from './web-metadata.mjs';

const out = new URL('../web-dist/', import.meta.url);
const site = publicBase(process.env.TRUEFAV_WEB_PUBLIC_URL);
const webClient = (process.env.TRUEFAV_WEB_GOOGLE_CLIENT_ID || '').trim();
if (webClient && !/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(webClient))
  throw Error('Web用GoogleクライアントIDの形式が正しくありません。');

const manifest = JSON.parse(await readFile('dist/manifest.json', 'utf8'));
if (webClient && webClient === manifest.oauth2?.client_id)
  throw Error('Chrome拡張とは別のウェブアプリケーション用IDを指定してください。');

// オフラインで起動できるよう、画面と読み込み先のファイルを一緒に集める。
const shell = new Map();
const worker = await readFile('web/sw.js', 'utf8');
const app = (await readFile('dist/index.html', 'utf8'))
  .replace(
    '<head>',
    '<head>\n    ' +
      [
        '<meta name="referrer" content="no-referrer">',
        "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; img-src 'self' https: data: blob:; frame-src https://www.instagram.com; connect-src 'self' https:; style-src 'self' 'unsafe-inline'; media-src 'self' blob: https:\">",
        '<meta name="truefav-google-client" content="' + webClient + '">',
        '<link rel="manifest" href="./manifest.webmanifest">',
        '<link rel="apple-touch-icon" href="./icons/180.png">',
        '<link rel="icon" href="./icons/192.png">',
      ].join('\n    '),
  )
  .replace('initial-scale=1.0', 'initial-scale=1.0, viewport-fit=cover')
  .replace(/<title>[^<]+<\/title>/, '<title>TrueFav｜お気に入りの保存・検索・整理（Web版）</title>');
const html = withMetadata(app, site, '');
shell.set('index.html', html);

for (const name of await readdir('dist/assets')) {
  if (/^[\w.-]+\.(js|css|woff2|png|svg)$/.test(name))
    shell.set('assets/' + name, await readFile('dist/assets/' + name));
}
for (const path of ['manifest.webmanifest', 'icons/180.png', 'icons/192.png', 'icons/512.png']) {
  shell.set(path, await readFile('web/' + path));
}
shell.set('privacy.html', await readFile('dist/privacy.html'));

for (const [, path] of html.matchAll(/(?:src|href)="\.\/([^"]+)"/g)) {
  if (!shell.has(path)) throw Error('Web版のファイルが不足しています ' + path);
}
if (!html.includes('./assets/') || !html.includes('manifest.webmanifest'))
  throw Error('Web版の起動ページを確認してください。');

// 画面かサービスワーカーのどちらかが変われば、ブラウザのキャッシュも切り替わる。
const hash = createHash('sha256').update(worker);
for (const [name, data] of shell) hash.update(name).update(data);
const revision = hash.digest('hex').slice(0, 20);
const sw = worker
  .replace('__SHELL__', JSON.stringify([...shell.keys()]))
  .replace('__REVISION__', JSON.stringify(revision));

await mkdir(new URL('assets/', out), { recursive: true });
await mkdir(new URL('icons/', out), { recursive: true });
// 紹介と使い方は静的ページ。アプリの起動時には画像を読み込まない。
for (const [dir, images] of Object.entries({
  'about/': ['preview.png', 'gallery.png'],
  'guide/': ['save.png', 'search.png', 'sync.png'],
})) {
  await mkdir(new URL(dir, out), { recursive: true });
  const page = await readFile('web/' + dir + 'index.html', 'utf8');
  await writeFile(new URL(dir + 'index.html', out), withMetadata(page, site, dir));
  for (const file of ['style.css', ...images]) {
    await writeFile(new URL(dir + file, out), await readFile('web/' + dir + file));
  }
}
for (const [name, data] of shell) await writeFile(new URL(name, out), data);
// 旧版のサービスワーカーは / と /index.html をキャッシュから返す。
// 引き継ぎ専用の入口は別のパスで配信し、今後も shell には含めない。
const handoff = app
  .replace('<link rel="manifest" href="./manifest.webmanifest">', '<meta name="robots" content="noindex">')
  .replace(/<title>[^<]+<\/title>/, '<title>TrueFav｜Web版から引き継ぐ</title>');
await writeFile(new URL('handoff.html', out), handoff);
for (const name of ['LICENSE.txt', 'ASSETS.md', 'THIRD_PARTY_LICENSES.txt', 'instagram-demo.mp4']) {
  await writeFile(new URL(name, out), await readFile('dist/' + name));
}

await writeFile(new URL('sw.js', out), sw);

// 前のビルドで生成された JavaScript と CSS のうち、使わなくなったものだけを片付ける。
for (const name of await readdir(new URL('assets/', out))) {
  if (/^index-[\w-]+\.(js|css)$/.test(name) && !shell.has('assets/' + name))
    await rm(new URL('assets/' + name, out));
}
console.log('TrueFav Web ' + manifest.version + ' · web-dist/ · ' + revision);
