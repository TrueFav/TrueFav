// Exercise generated files in an isolated DOM with an in-memory IndexedDB.
import { Window } from 'happy-dom';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Script } from 'node:vm';
import { publicBase, withMetadata } from './web-metadata.mjs';

const read = (file) => readFileSync('web-dist/' + file, 'utf8');

// 生成済み HTML の設定を、外部ファイルの読み込みやスクリプト実行をせずに調べる。
async function checkPageHead(file, expectedRules) {
  const win = new Window({
    settings: {
      disableJavaScriptEvaluation: true,
      disableJavaScriptFileLoading: true,
      disableCSSFileLoading: true,
      disableIframePageLoading: true,
    },
  });
  try {
    const doc = new win.DOMParser().parseFromString(read(file), 'text/html');
    const head = [...doc.head.children];
    const firstResource = head.findIndex((node) => node.matches('link, script, style'));

    // 読み込み開始後の指定や、後から追加された別の指定も見逃さない。
    function policy(selector) {
      const entries = doc.querySelectorAll(selector);
      assert.equal(entries.length, 1, file + ' ' + selector);
      const position = head.indexOf(entries[0]);
      assert.ok(position >= 0 && position < firstResource, file + ' 設定の位置 ' + selector);
      return entries[0].content;
    }

    assert.equal(policy('meta[name="referrer" i]'), 'no-referrer', file + ' リファラー');
    const csp = policy('meta[http-equiv="Content-Security-Policy" i]');
    const rules = csp
      .split(';')
      .map((rule) => rule.trim())
      .filter(Boolean);
    assert.deepEqual(rules.sort(), expectedRules.sort(), file + ' CSP');

    if (file.endsWith('index.html')) {
      const base = publicBase(process.env.TRUEFAV_WEB_PUBLIC_URL);
      const directory = file.slice(0, -'index.html'.length);
      const canonical = doc.querySelectorAll('link[rel="canonical"]');
      if (base) {
        const url = base + directory;
        assert.equal(canonical.length, 1);
        assert.equal(canonical[0].getAttribute('href'), url);
        const fields = {
          'og:title': doc.title,
          'og:description': doc.querySelector('meta[name=description]').content,
          'og:type': 'website',
          'og:url': url,
          'og:image': base + 'about/preview.png',
          'twitter:card': 'summary_large_image',
          'twitter:image': base + 'about/preview.png',
        };
        for (const [key, value] of Object.entries(fields)) {
          const entries = doc.querySelectorAll(
            'meta[' + (key.startsWith('og:') ? 'property' : 'name') + '="' + key + '"]',
          );
          assert.equal(entries.length, 1, key);
          assert.equal(entries[0].content, value, key);
        }
      } else {
        assert.equal(canonical.length, 0);
        assert.equal(doc.querySelector('meta[property^="og:"],meta[name^="twitter:"]'), null);
      }
      if (directory) {
        assert.equal(doc.querySelector('script, iframe, form, meta[name=truefav-google-client]'), null);
        assert.ok(doc.querySelector('a[href="../index.html?demo=1"]'));
        assert.ok(doc.querySelector('a[href="../"]'));
        for (const link of doc.querySelectorAll('a[href^="#"]'))
          assert.ok(doc.getElementById(link.getAttribute('href').slice(1)), link.textContent);
        if (directory === 'about/') {
          const gallery = doc.querySelector('#features img[src="./gallery.png"]');
          const bytes = readFileSync('web-dist/about/gallery.png');
          assert.ok(gallery?.alt);
          assert.equal(Number(gallery.width), bytes.readUInt32BE(16));
          assert.equal(Number(gallery.height), bytes.readUInt32BE(20));
          assert.ok(doc.querySelector('.hero a[href="../guide/#chrome"]'));
          assert.ok(doc.querySelector('#developers'));
          assert.ok(doc.querySelector('header a[href="../guide/"]'));
          // Googleのアプリ情報からも参照するため、公開済みのリンクと移動先を維持する。
          assert.ok(doc.querySelector('#truefav-mcp a[href="#mcp-terms"]'));
          assert.ok(doc.querySelector('#truefav-mcp a[href="../privacy.html#privacy"]'));
        } else {
          assert.ok(doc.querySelector('a[href="../about/"]'));
          for (const name of ['save', 'search', 'sync']) {
            const img = doc.querySelector('img[src="./' + name + '.png"]');
            const data = readFileSync('web-dist/guide/' + name + '.png');
            assert.ok(img?.alt);
            assert.equal(Number(img.getAttribute('width')), data.readUInt32BE(16));
            assert.equal(Number(img.getAttribute('height')), data.readUInt32BE(20));
          }
        }
      }
    }

    if (file === 'handoff.html') {
      assert.equal(policy('meta[name=robots]'), 'noindex');
      assert.equal(doc.querySelector('link[rel=manifest]'), null);
      return doc.querySelector('script[type=module][src]')?.getAttribute('src');
    }

    // Web 用 ID を指定したビルドでは、配信用 HTML への入れ忘れや取り違えも検出する。
    if (file === 'index.html') {
      const client = policy('meta[name="truefav-google-client"]');
      const expected = process.env.TRUEFAV_WEB_GOOGLE_CLIENT_ID?.trim();
      if (expected) assert.ok(client === expected, '指定した Google Web 用 ID と配信ファイルが一致しません');
      if (client) assert.match(client, /^[-\w]+\.apps\.googleusercontent\.com$/);
      return client;
    }

    // キャッシュに入る方針ページにも、配布用と同じ原文と素材の案内が必要。
    if (file === 'privacy.html') {
      assert.match(doc.querySelector('#privacy').textContent, /TrueFav MCP/);
      const license = readFileSync('LICENSE.txt', 'utf8').replaceAll('\r\n', '\n');
      const assets = readFileSync('ASSETS.md', 'utf8');
      assert.equal(read('LICENSE.txt').replaceAll('\r\n', '\n'), license);
      assert.equal(read('ASSETS.md'), assets);
      assert.equal(doc.querySelector('#mit').textContent, license.split('\n----\n')[0].trim());
      assert.ok(doc.querySelector('#continuity a[href="#assets"]'));
      assert.ok(doc.querySelector('#assets a[href="#mit"]'));
      const terms = doc.querySelector('#assets').textContent;
      assert.match(terms, /ロゴ画像自体にもMITライセンスは適用しません/);
      assert.match(terms, /make-demo-video\.py/);
    }
  } finally {
    await win.happyDOM.close();
  }
}

const appRules = [
  "default-src 'self'",
  "script-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "img-src 'self' https: data: blob:",
  'frame-src https://www.instagram.com',
  "connect-src 'self' https:",
  "style-src 'self' 'unsafe-inline'",
  "media-src 'self' blob: https:",
];
const webClient = await checkPageHead('index.html', appRules);
const handoffScript = await checkPageHead('handoff.html', appRules);
for (const file of ['about/index.html', 'guide/index.html'])
  await checkPageHead(file, [
    "default-src 'none'",
    "img-src 'self'",
    "style-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
  ]);
for (const path of [
  'about/style.css',
  'about/preview.png',
  'about/gallery.png',
  'guide/style.css',
  'guide/save.png',
  'guide/search.png',
  'guide/sync.png',
])
  assert.deepEqual(readFileSync('web-dist/' + path), readFileSync('web/' + path));
for (const invalid of [
  'http://site.test/',
  'https://a:b@site.test/',
  'https://site.test/app',
  'https://site.test/?id=1/',
  'https://site.test/../',
  'https://site.test/"bad/',
])
  assert.throws(() => publicBase(invalid));
const aboutSource = readFileSync('web/about/index.html', 'utf8');
assert.equal(withMetadata(aboutSource, publicBase(''), 'about/'), aboutSource);
assert.ok(
  withMetadata(aboutSource, publicBase('https://site.test/sub/'), 'about/').includes(
    'href="https://site.test/sub/about/"',
  ),
);
await checkPageHead('privacy.html', [
  "default-src 'none'",
  'img-src data:',
  "style-src 'unsafe-inline'",
  "base-uri 'none'",
  "form-action 'none'",
]);

const html = read('index.html');
const script = html.match(/<script [^>]*src="\.\/(assets\/[\w.-]+\.js)"/)?.[1];
assert.ok(script);
assert.equal(handoffScript, './' + script);
const code = read(script);
const scopes = code.match(/https:\/\/www\.googleapis\.com\/auth\/[\w./-]+/g);
assert.deepEqual([...new Set(scopes)], ['https://www.googleapis.com/auth/drive.file'], 'Google の認証範囲');

const worker = read('sw.js');
new Script(worker);
assert.ok(worker.includes(script));
assert.ok(!worker.includes('about/'));
assert.ok(!worker.includes('guide/'));
assert.ok(!worker.includes('handoff.html'));
for (const asset of ['assets/pdf-reader.js', 'assets/pdf-worker.js']) {
  assert.ok(worker.includes(asset));
  assert.equal(read(asset), readFileSync('dist/' + asset, 'utf8'));
}
assert.ok(!worker.includes('__REVISION__'));
const manifest = JSON.parse(read('manifest.webmanifest'));
// OS から共有された URL と本文は、アプリ内の受け口へ POST で渡す。
assert.equal(manifest.scope, './');
assert.equal(manifest.id, './');
assert.equal(manifest.start_url, './index.html');
assert.deepEqual(manifest.share_target, {
  action: './share-target',
  method: 'POST',
  enctype: 'application/x-www-form-urlencoded',
  params: { title: 'title', text: 'text', url: 'url' },
});

for (const { src, sizes } of manifest.icons) {
  const data = readFileSync('web-dist/' + src);
  assert.equal(sizes, data.readUInt32BE(16) + 'x' + data.readUInt32BE(20));
}
for (const file of ['manifest.json', 'background.js', 'content.js', 'truefav.config.json']) {
  assert.ok(!existsSync('web-dist/' + file));
}

const db = new IDBFactory();

async function until(check) {
  for (let i = 0; i < 90; i++) {
    if (check()) return;
    await new Promise((done) => setTimeout(done, 20));
  }
  throw Error('Timed out waiting for ' + check);
}

async function open(fragment, inspect, language = 'ja') {
  const win = new Window({
    url: 'https://fixture.example/test/index.html' + fragment,
    settings: {
      disableJavaScriptFileLoading: true,
      disableCSSFileLoading: true,
      disableIframePageLoading: true,
      disableComputedStyleRendering: true,
    },
  });
  try {
    const doc = win.document;
    doc.body.innerHTML = '<div id="app"></div>';
    // 認証先には通信せず、配信ファイルと同じ設定で接続ボタンを確認する。
    const client = doc.createElement('meta');
    client.name = 'truefav-google-client';
    client.content = webClient;
    doc.head.append(client);

    for (const [key, value] of Object.entries({
      indexedDB: db,
      IDBKeyRange,
      BroadcastChannel: undefined,
      crypto: globalThis.crypto,
      CompressionStream,
      DecompressionStream,
      TextEncoder,
      TextDecoder,
      TextDecoderStream,
      Blob,
      structuredClone,
      fetch: async () => {
        throw Error('offline');
      },
    }))
      Object.defineProperty(win, key, { value, configurable: true });
    Object.defineProperty(win.navigator, 'locks', {
      value: {
        // 同期はオプションを指定し、MCP は名前と関数だけでロックを取得する。
        request(_name, optionsOrCallback, callback) {
          return (callback ?? optionsOrCallback)();
        },
      },
    });
    if (language) win.localStorage.setItem('truefav-language', language);
    win.eval(code);
    await until(() => doc.querySelector('.post-card,.empty-state'));
    await inspect(doc, win);
  } finally {
    await win.happyDOM.close();
  }
}

const target = 'https://example.org/read?one=a%20b&two=2#title';
const share = '#' + new URLSearchParams({ share: target, title: '読む本', text: '読書リスト' });
await open(share, async (doc, win) => {
  assert.equal(win.location.hash, '');
  for (const container of ['.empty-state', '.sidebar-bottom']) {
    const link = doc.querySelector(container + ' .guide-link');
    assert.equal(link.getAttribute('href'), './guide/');
    assert.equal(link.hreflang, 'ja');
    assert.ok(link.relList.contains('noopener'));
  }
  assert.equal(doc.querySelectorAll('.post-card').length, 0);
  const form = doc.querySelector('#bookmark-form');
  assert.equal(form.querySelector('input[type=url]').value, target);
  assert.equal(form.querySelector('[name=text]').value, '読書リスト');
  doc.querySelector('dialog').close();
});
await open(share, async (doc, win) => {
  assert.equal(doc.querySelectorAll('.post-card').length, 0);
  const form = doc.querySelector('#bookmark-form');
  form.querySelector('textarea[name=memo]').value = 'テスト用メモ';
  form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => doc.querySelector('.post-card'));
  assert.ok(doc.querySelector('.post-card').textContent.includes('読む本'));
});
await open('', async (doc, win) => {
  assert.equal(doc.querySelectorAll('.post-card').length, 1);
  const input = doc.querySelector('[type=search]');
  input.value = 'unfindable';
  input.dispatchEvent(new win.Event('input'));
  await until(() => doc.querySelector('.search-empty'));
  input.value = 'テスト用メモ';
  input.dispatchEvent(new win.Event('input'));
  await until(() => doc.querySelector('.post-card'));
  doc.querySelector('.heading-actions button[aria-label="スマホから保存"]').click();
  await until(() => doc.querySelector('#settings-tab-social'));
  assert.equal(doc.querySelector('#settings-tab-social').getAttribute('aria-selected'), 'true');
  assert.deepEqual(
    [...doc.querySelectorAll('.settings-tabs [role=tab]')].map((tab) => tab.textContent.trim()),
    ['基本設定', 'スマホから保存', '保存先と同期', 'AI連携', 'バックアップとデータ管理'],
  );
  assert.equal(doc.querySelector('.social-site'), null);
  assert.equal(
    doc.querySelector('.sharing-guide input').value,
    'https://fixture.example/test/index.html#share=&text=',
  );
  doc.querySelector('#settings-tab-storage').click();
  // 一覧の描画直後は、接続先を確認中のため全ボタンが一時的に無効なことがある。
  await until(() =>
    doc.querySelector('.connection-status')?.textContent.includes('現在はこの端末だけに保存'),
  );
  doc.querySelector('#provider-tab-googledrive').click();
  assert.equal(doc.querySelector('#provider-panel button[type=submit]').disabled, !webClient);
  assert.doesNotMatch(
    doc.querySelector('#provider-panel').textContent,
    /認証期限|リダイレクト|クライアントID|https?:/,
  );
  if (webClient) assert.match(doc.querySelector('#provider-panel').textContent, /TrueFavが作成したファイル/);
  else
    assert.match(doc.querySelector('#provider-panel').textContent, /この版ではGoogle Driveに接続できません/);
  doc.querySelector('#provider-tab-dropbox').click();
  const dropbox = doc.querySelector('#provider-panel');
  assert.doesNotMatch(dropbox.textContent, /登録|準備が必要|アプリキー|リダイレクト|https?:/);
  if (dropbox.querySelector('button[type=submit]').disabled)
    assert.match(dropbox.textContent, /この版ではDropboxに接続できません/);
});
await open('?demo=1', async (doc) => {
  assert.equal(doc.querySelectorAll('.post-card').length, 24);
  assert.equal(doc.querySelector('.guide-link'), null);
  doc.querySelector('.settings-button').click();
  doc.querySelector('#settings-tab-ai').click();
  assert.match(doc.querySelector('#settings-panel').textContent, /自分のライブラリでAI連携/);
  assert.equal(doc.querySelector('.ai-setup, .mcp-remote, .mcp-export, .mcp-inbox'), null);
});
await open(
  '',
  async (doc, win) => {
    assert.equal(doc.documentElement.lang, 'en');
    assert.match(doc.querySelector('.post-card').textContent, /テスト用メモ/);
    doc.querySelector('.settings-button').click();
    await until(() => doc.querySelector('#truefav-language'));
    assert.equal(doc.querySelector('#truefav-language').value, 'en');
    assert.equal(doc.querySelector('#settings-tab-general').textContent.trim(), 'General');
    assert.equal(doc.querySelector('#settings-tab-social').textContent.trim(), 'Save from phone');
    assert.equal(doc.querySelector('#settings-tab-ai').textContent.trim(), 'AI integration');
    assert.equal(doc.querySelector('#settings-tab-data').textContent.trim(), 'Backups & data');
    doc.querySelector('dialog[open]').close();
    const remove = doc.querySelector('.post-card [aria-label="Move bookmark to trash"]');
    remove.click();
    await until(() => doc.querySelector('dialog[open] .button.danger'));
    doc.querySelector('dialog[open] .button.danger').click();
    await until(() => !doc.querySelector('.post-card'));
    doc.querySelector('.trash-nav').click();
    await until(() => doc.querySelector('.trash-row'));
    assert.match(doc.querySelector('.trash-row').textContent, /読む本/);
    win.confirm = () => false;
    doc.querySelector('.trash-controls button:last-child').click();
    assert.ok(doc.querySelector('.trash-row'));
    doc.querySelector('.trash-controls button').click();
    await until(() => doc.querySelector('.post-card') && !doc.querySelector('.trash-row'));
    assert.match(doc.querySelector('.post-card').textContent, /テスト用メモ/);
  },
  'en',
);
await open('', async (doc) => {
  assert.equal(doc.documentElement.lang, 'ja');
  assert.match(doc.querySelector('.post-card').textContent, /テスト用メモ/);
  assert.match(doc.querySelector('.trash-nav').textContent, /ゴミ箱/);
});
await open('?demo=1&lang=en', async (doc) => {
  assert.equal(doc.documentElement.lang, 'en');
  assert.equal(doc.querySelectorAll('.post-card').length, 24);
});
for (const [language, trash, aiTab, dataTab] of [
  ['ko', '휴지통', 'AI 연동', '백업 및 데이터 관리'],
  ['zh-CN', '回收站', 'AI 连接', '备份与数据管理'],
  ['zh-TW', '資源回收筒', 'AI 連線', '備份與資料管理'],
]) {
  await open(
    '',
    async (doc) => {
      assert.equal(doc.documentElement.lang, language);
      assert.match(doc.querySelector('.post-card').textContent, /テスト用メモ/);
      assert.ok(doc.querySelector('.trash-nav').textContent.includes(trash));
      doc.querySelector('.settings-button').click();
      await until(() => doc.querySelector('#settings-tab-data'));
      assert.equal(doc.querySelector('#truefav-language').options.length, 5);
      assert.equal(doc.querySelector('#truefav-language').value, language);
      assert.equal(doc.querySelector('#settings-tab-ai').textContent.trim(), aiTab);
      assert.equal(doc.querySelector('#settings-tab-data').textContent.trim(), dataTab);
    },
    language,
  );
}
await open('', async (doc, win) => {
  doc.querySelector('.settings-button').click();
  await until(() => doc.querySelector('#settings-tab-data'));
  doc.querySelector('#settings-tab-data').click();
  await until(() => doc.querySelector('#automatic-backups'));
  assert.equal(doc.querySelector('#automatic-backups').checked, false);
  doc.querySelector('#automatic-backups').click();
  await until(() => doc.querySelector('.recovery-point,.recovery-error'));
  assert.ok(!doc.querySelector('.recovery-error'), doc.querySelector('.recovery-panel').textContent);
  assert.equal(doc.querySelectorAll('.recovery-point').length, 1);
  win.confirm = () => true;
  doc.querySelector('.recovery-panel .danger-quiet').click();
  await until(
    () => !doc.querySelector('.recovery-point') && !doc.querySelector('#automatic-backups').checked,
  );
});
// チャンネル単独で登録し、再読み込み後の表示名の変更とリンクの解除を確認する。
const video = 'https://youtu.be/sample00001';
const channel = 'https://www.youtube.com/@sample';
await open('#' + new URLSearchParams({ share: video, title: '動画の確認' }), async (doc, win) => {
  const form = doc.querySelector('#bookmark-form');
  const field = form.querySelector('[name=youtubeChannel]');
  const check = form.querySelector('.tf-channel-confirm input');
  const url = form.querySelector('input[type=url]');
  assert.equal(field.disabled, false);
  field.value = channel + '?si=private';
  field.dispatchEvent(new win.Event('input'));
  check.click();
  url.value = 'https://example.net/';
  url.dispatchEvent(new win.Event('input'));
  assert.equal(field.disabled, true);
  url.value = video;
  url.dispatchEvent(new win.Event('input'));
  assert.equal(field.value, '');
  assert.equal(check.checked, false);
  field.value = channel + '?si=private';
  field.dispatchEvent(new win.Event('input'));
  assert.equal(check.required, true);
  check.click();
  form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => doc.querySelector('.author-profile')?.href === channel);
  assert.equal(doc.querySelector('.author-profile').textContent, '@sample');
});
await open('', async (doc, win) => {
  const card = () => doc.querySelector('a.original-link[href="' + video + '"]')?.closest('.post-card');
  const edit = () => card().querySelector('[aria-label="ブックマークを編集"]').click();
  const submit = () =>
    doc
      .querySelector('#bookmark-form')
      .dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(card().querySelector('.author-profile').href, channel);
  edit();
  assert.equal(doc.querySelector('[name=youtubeChannel]').value, channel);
  doc.querySelector('[name=author]').value = '木の棚';
  submit();
  await until(() => card()?.querySelector('.author-profile')?.textContent === '木の棚');
  edit();
  const field = doc.querySelector('[name=youtubeChannel]');
  field.value = '';
  field.dispatchEvent(new win.Event('input'));
  submit();
  await until(() => card()?.querySelector('strong.author-name')?.textContent === '木の棚');
  assert.equal(card().querySelector('.author-profile'), null);
});
console.log(
  'Web build OK: referrer, CSP, Drive scopes, worker, icons, share, cancel, save, reopen, search, settings, demo, five languages, trash, restore, automatic backups and YouTube channel edits',
);
