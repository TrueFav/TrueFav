import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { demoCover } from '../src/ui/demo-cover';
import { applicationName, currentLanguage, languages, setLanguage } from '../src/lib/i18n';

const text = (path: string) => readFileSync(path, 'utf8');

test('ストアへのリンクに付ける値は言語と固定の掲載場所だけ', () => {
  const base = 'https://chromewebstore.google.com/detail/truefav/fccbmenenimjnpoimmbdpjmdbelmikeo?hl=';
  const links = (path: string) =>
    [
      ...text(path)
        .replaceAll('&amp;', '&')
        .matchAll(/https:\/\/chromewebstore\.google\.com\/detail\/truefav\/[^"\s)]+/g),
    ].map((m) => m[0]);
  for (const lang of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW']) {
    const suffix = lang === 'ja' ? '' : lang + '/';
    const expected = (source: string) =>
      base + lang + '&utm_source=' + source + '&utm_medium=referral&utm_campaign=chrome_extension';
    for (const page of ['about', 'guide'])
      assert.deepEqual(links('web/' + page + '/' + suffix + 'index.html'), [expected('truefav_' + page)]);
    assert.deepEqual(links(lang === 'en' ? 'README.md' : 'README.' + lang + '.md'), [expected('github')]);
  }
  assert.deepEqual(
    links('docs/store-listing.md').filter((link) => link.includes('utm_source=')),
    ['ja', 'en'].map(
      (lang) => base + lang + '&utm_source=youtube&utm_medium=video&utm_campaign=chrome_extension',
    ),
  );
});

test('一覧と拡張の正式名称が5言語で一致し、ホーム画面では短い名前を保つ', (t) => {
  const previous = currentLanguage();
  t.after(() => setLanguage(previous));
  for (const locale of Object.keys(languages)) {
    setLanguage(locale);
    const messages = JSON.parse(text(`public/_locales/${locale.replace('-', '_')}/messages.json`));
    assert.equal(applicationName(), messages.appName.message, locale);
  }
  setLanguage('ja');
  const app = JSON.parse(text('web/manifest.webmanifest'));
  assert.equal(app.name, applicationName());
  assert.equal(app.short_name, 'TrueFav');
  assert.ok(text('index.html').includes(`<title>${applicationName()}</title>`));
});

test('ストアの名称と短い紹介が拡張に一致し、5言語の掲載文が文字数に収まる', () => {
  for (const locale of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW']) {
    const messages = JSON.parse(text(`public/_locales/${locale.replace('-', '_')}/messages.json`));
    const suffix = locale === 'ja' ? '' : '.' + locale;
    const doc = text(`docs/store-listing${suffix}.md`).replaceAll('\r', '');
    const [header, details] = doc.split(/^---$/m);
    const [intro, description] = locale === 'ja' ? header.split('## 詳しい紹介') : [header, details];
    const [title, summary] = intro
      .replace(/^# /, '')
      .split('\n')
      .filter((line) => line && !line.startsWith('##'))
      .slice(-2);
    assert.equal(title, messages.appName.message, locale);
    assert.equal(summary, messages.appDescription.message, locale);
    assert.ok(title.length <= 75 && summary.length <= 132, locale);
    // コピー用の本文と同じく見出しの記号を外し、末尾まで改行をCRLFで数える。
    const body = description.trim().replace(/^### /gm, '').replaceAll('\n', '\r\n');
    assert.ok(body.length > 0 && body.length + 2 <= 4000, locale);
  }
});

test('ストアの掲載文で対応SNSを6件以上まとめて列挙しない', () => {
  // 初回設定にあるサイト名の長い列挙を検出する。個別の機能や通信先の説明は残せる。
  const sites = [
    /\bX\b/,
    /pixiv/i,
    /YouTube/i,
    /Bluesky/i,
    /Misskey/i,
    /TikTok/i,
    /ニコニコ動画|니코니코 동화|Niconico (?:動画|动画|動畫|Video)/i,
    /ニコニコ静画|니코니코 정화|Niconico (?:静画|靜畫|Seiga)/i,
    /Mastodon/i,
  ];
  for (const locale of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW']) {
    const suffix = locale === 'ja' ? '' : '.' + locale;
    const doc = text(`docs/store-listing${suffix}.md`).split(/^---\s*$/m);
    const description = doc[locale === 'ja' ? 0 : 1];
    assert.ok(description?.trim(), locale);
    for (const paragraph of description.split(/\r?\n\s*\r?\n/)) {
      const count = sites.filter((site) => site.test(paragraph)).length;
      assert.ok(count <= 5, `${locale}の説明に${count}サイトが集中しています。掲載文を確認してください。`);
    }
  }
});

test('本体のMIT表記と素材一覧は同じ版を対象にする', () => {
  const pkg = JSON.parse(text('package.json'));
  const lock = JSON.parse(text('package-lock.json')).packages[''];
  assert.equal(pkg.license, 'MIT');
  assert.equal(lock.license, pkg.license);
  assert.equal(pkg.private, true);

  const license = text('LICENSE.txt');
  const assets = text('ASSETS.md');
  assert.ok(license.includes('TrueFav ' + pkg.version));
  assert.ok(assets.includes('TrueFav ' + pkg.version));
  assert.match(license, /^MIT License\s+Copyright \(c\) 2026 TrueFav contributors/);
  assert.match(license, /copies or substantial portions of the Software/);
  assert.match(license, /THE SOFTWARE IS PROVIDED "AS IS"/);
  assert.match(license, /ASSETS\.md/);
  assert.match(assets, /ロゴ画像自体にもMITライセンスは適用しません/);
});

test('動画とMCPで使う表紙は同じ制作時のものを収録する', () => {
  const video = readFileSync('public/instagram-demo.mp4');
  const digest = createHash('sha256').update(video).digest('hex');
  const source = text('src/ui/demo-cover.ts');
  assert.ok(source.includes('// MP4 SHA-256: ' + digest), '動画と表紙を一緒に生成してください。');

  const bytes = Buffer.from(demoCover, 'base64');
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
  assert.equal(video.toString('ascii', 4, 8), 'ftyp');
});
