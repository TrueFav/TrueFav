import { androidPrivacyPage } from './android-privacy.mjs';
import { build } from 'esbuild';
import { withGuideStyles, exampleMovies } from './guide-styles.ts';
import { writeLibraryPages } from './library-pages.mjs';
import { withSiteAnalytics, writeSiteAnalytics } from './site-analytics.mjs';
// Web 版の公開先には画面に必要なものだけを出す。拡張専用のファイルや設定は含めない。

import { mkdir, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import {
  localePath,
  officialSearchFiles,
  officialSite,
  pageLocales,
  publicBase,
  verificationFile,
  withLanguages,
  withMetadata,
} from './web-metadata.mjs';

const out = new URL('../web-dist/', import.meta.url);
const site = publicBase(process.env.TRUEFAV_WEB_PUBLIC_URL);
// 共有先が固定されたショートカットは、実機確認したリンクを指定した公式配布だけで使う。
const shortcut = process.env.TRUEFAV_IOS_SHORTCUT_URL?.trim();
if (
  shortcut &&
  (site !== officialSite || !/^https:\/\/www\.icloud\.com\/shortcuts\/[a-f0-9]{32}$/i.test(shortcut))
)
  throw Error('公式サイト用のiCloudショートカット共有URLを指定してください。');
// 公開リンクだけを格納した QR (v5-M、余白込み45px)。配布先を変更するときは
// 画像とURLを一緒に差し替える。未登録のURLでは古いQRを使わず、通常のリンクだけを出す。
const shortcutQr =
  shortcut === 'https://www.icloud.com/shortcuts/8e23a52e63e74bf585ceed2211f6a2be'
    ? ' data-qr="iVBORw0KGgoAAAANSUhEUgAAAC0AAAAtAQAAAAASYd83AAABK0lEQVR42mP8z8DAwPCTiYGBgYGBAZVi+ah+93OkBRP7wSIueQbGLwm2H8+rMzFwm09vYGBi+LPQiYGBiblGbA8fA+MHVQeG1xYM///d0a3/wfj1xhExt26m33NZ+O8yMLHdt7XpZWD8m8YUfzqT5af8LMmHDQz/tDmOcVUw/ldYf4DrAcPfr0bHmn4w/LjUJXK/gokxxNTjNwPjt+Anst/NGb4uvlc2+QcT4/fjedsZGL+7vHwlGMnEJPAnYRcD0x8N3pMnGVjYhYLN1a8x/dlqqs3IwPj5xkqjtaoM/5Yffc/1g+nTm5/ffzQw/v8hHMvPxPRRfonSAwbG789NDY0ZGb5EnRJhr2D8kvmITa+VieF7FoNBA+P35/s2vjrI9NPo4iyJBkY8wQMAvzJxhuhdD4UAAAAASUVORK5CYII="'
    : '';
// 公式の配布リンクがあるときは、手動作成の手順を追加と使い方の案内に置き換える。
// リンクを選ぶまではAppleに接続しない。
function installShortcut(html, lang) {
  if (!shortcut) return html;
  const labels = {
    ja: 'iPhone・iPadに「TrueFavに保存」を追加',
    en: 'Get Save to TrueFav for iPhone or iPad',
    ko: 'iPhone 또는 iPad에 ‘TrueFav에 저장’ 추가',
    'zh-CN': '在 iPhone 或 iPad 上添加“保存到 TrueFav”',
    'zh-TW': '在 iPhone 或 iPad 加入「儲存到 TrueFav」',
  };
  const link = `<a class="demo install-shortcut" href="${shortcut}" rel="noopener noreferrer" target="_blank">${labels[lang]} ↗</a>`;
  const instructions = {
    ja: 'iPhone・iPadで上のリンクを開き、ショートカットを追加します。次からは保存したいページや投稿の共有メニューで「TrueFavに保存」を選び、リンクを確認して保存します。',
    en: 'Open the link on your iPhone or iPad and add the shortcut. To save a page or post, choose “TrueFavに保存” (Save to TrueFav) from the share sheet, check the link and save.',
    ko: 'iPhone 또는 iPad에서 위 링크를 열고 단축어를 추가하세요. 페이지나 게시물의 공유 메뉴에서 ‘TrueFavに保存’(TrueFav에 저장)을 선택하고 링크를 확인한 후 저장하세요.',
    'zh-CN':
      '在 iPhone 或 iPad 上打开上方链接，添加快捷指令。之后在网页或帖子的共享菜单中选择“TrueFavに保存”（保存到 TrueFav），确认链接后保存。',
    'zh-TW':
      '在 iPhone 或 iPad 上開啟上方連結並加入捷徑。接著在網頁或貼文的分享選單中選擇「TrueFavに保存」（儲存到 TrueFav），確認連結後儲存。',
  };
  const scan = {
    ja: 'PCでご覧の場合は「スマホから保存」を開き、iPhone・iPadのカメラで追加用のQRコードを読み取れます。',
    en: 'On a computer, open Save from phone and scan the QR code with your iPhone or iPad camera.',
    ko: '컴퓨터에서 ‘스마트폰에서 저장’을 열고 iPhone 또는 iPad 카메라로 QR 코드를 스캔하세요.',
    'zh-CN': '如果你正在使用电脑，请打开“从手机保存”，用 iPhone 或 iPad 的相机扫描二维码。',
    'zh-TW': '如果你正在使用電腦，請開啟「從手機儲存」，用 iPhone 或 iPad 的相機掃描 QR Code。',
  };
  const setup =
    lang === 'ja' ? '<p><a href="../index.html#phone-setup">「スマホから保存」で共有を試す</a></p>' : '';
  return html.replace(/<details id="iphone"[^>]*>([\s\S]*?)<\/details>/, (_, content) => {
    // 保存場所がブラウザとホーム画面で分かれる注意書きは残す。
    const storage = content.match(/<p>[^<]+<\/p>\s*$/)?.[0];
    if (!storage) throw Error('iPhoneの保存先の注意書きが見つかりません。');
    return `<div id="iphone">${link}<p>${instructions[lang]}</p>${shortcutQr ? '<p>' + scan[lang] + '</p>' : ''}${setup}${storage}</div>`;
  });
}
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
        "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; img-src 'self' https: data: blob:; frame-src https://www.instagram.com https://www.tiktok.com/player/v1/ 'self' https://www.youtube-nocookie.com/embed/ https://misskey.io/embed/notes/ https://mastodon.social https://embed.bsky.app/embed/ https://platform.twitter.com/embed/Tweet.html; connect-src 'self' https:; style-src 'self' 'unsafe-inline'; media-src 'self' blob: https:\">",
        '<meta name="truefav-google-client" content="' + webClient + '">',
        ...(shortcut ? [`<meta name="truefav-ios-shortcut" content="${shortcut}"${shortcutQr}>`] : []),
        '<link rel="manifest" href="./manifest.webmanifest">',
        '<link rel="apple-touch-icon" href="./icons/180.png">',
        '<link rel="icon" href="./icons/192.png">',
      ].join('\n    '),
  )
  .replace('initial-scale=1.0', 'initial-scale=1.0, viewport-fit=cover')
  .replace('</title>', '（Web版）</title>');
const html = withMetadata(app, site, '');
shell.set('index.html', html);
shell.set('embed.html', await readFile('dist/embed.html'));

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
await mkdir(new URL('about/', out), { recursive: true });
// 紹介と使い方は静的ページ。アプリの起動時には画像を読み込まない。
// 公式用の検索設定は別のホストやサブパスに持ち込まない。同じ出力先を再利用する場合も確認する。
for (const [name, data] of Object.entries(officialSearchFiles())) {
  const target = new URL(name, out);
  if (site === officialSite) {
    await writeFile(target, data);
  } else if (name === verificationFile) {
    await rm(target, { force: true });
  } else {
    const old = await readFile(target, 'utf8').catch((e) => {
      if (e.code !== 'ENOENT') throw e;
    });
    if (old === data) await rm(target);
  }
}
const analytics = await writeSiteAnalytics(out, site, process.env.TRUEFAV_GA4_ID);
await writeFile(new URL('languages.css', out), await readFile('web/languages.css'));
for (const [dir, images] of Object.entries({
  'about/': ['preview.png', 'gallery.png'],
  'guide/': ['save.png', 'search.png', 'sync.png'],
})) {
  for (const lang of pageLocales) {
    const path = dir + localePath(lang);
    await mkdir(new URL(path, out), { recursive: true });
    const html = await readFile('web/' + path + 'index.html', 'utf8');
    const page = dir === 'guide/' ? withGuideStyles(installShortcut(html, lang), lang) : html;
    const localized = withMetadata(withLanguages(page, lang), site, path);
    await writeFile(new URL(path + 'index.html', out), analytics ? withSiteAnalytics(localized) : localized);
    const files = lang === 'ja' ? ['style.css', ...images] : dir === 'about/' ? images : ['search.png'];
    for (const file of files)
      await writeFile(new URL(path + file, out), await readFile('web/' + path + file));
  }
}
// 目的別の動画はガイドの配布物にだけ含める。オフライン用の初回キャッシュには入れない。
await mkdir(new URL('guide/examples/', out), { recursive: true });
for (const name of exampleMovies) {
  for (const ext of ['mp4', 'png']) {
    const path = 'guide/examples/' + name + '.' + ext;
    await writeFile(new URL(path, out), await readFile('web/' + path));
  }
}
// ガイド本文はこのページのDOMから読む。検索語や閲覧箇所をサーバーに送らない。
await build({
  entryPoints: ['src/guide/search.ts'],
  outfile: 'web-dist/guide/search.js',
  bundle: true,
  minify: true,
  target: 'es2022',
});
await mkdir(new URL('about/android/', out), { recursive: true });
for (const lang of pageLocales) {
  const extensions = lang === 'ja' || lang === 'en' ? ['mp4', 'png', 'vtt'] : ['vtt'];
  for (const ext of extensions) {
    const path = 'about/android/' + lang + '.' + ext;
    await writeFile(new URL(path, out), await readFile('web/' + path));
  }
}
await writeLibraryPages(out, site);
await writeFile(new URL('android-privacy.html', out), await androidPrivacyPage());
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

// 配布開始後に公開済みの版だけを指定する。開発中の package.json の版は通知しない。
const releases = JSON.parse(await readFile('web/mobile-release.json', 'utf8'));
for (const os of ['android', 'ios']) {
  const value = releases[os];
  if (value !== null && (typeof value !== 'string' || !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(value)))
    throw new Error('Invalid mobile release: ' + os);
}
await writeFile(
  new URL('mobile-release.json', out),
  JSON.stringify({ android: releases.android, ios: releases.ios }),
);

// 前のビルドで生成された JavaScript と CSS のうち、使わなくなったものだけを片付ける。
for (const name of await readdir(new URL('assets/', out))) {
  if (/^index-[\w-]+\.(js|css)$/.test(name) && !shell.has('assets/' + name))
    await rm(new URL('assets/' + name, out));
}
console.log('TrueFav Web ' + manifest.version + ' · web-dist/ · ' + revision);
