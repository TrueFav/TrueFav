// Exercise generated files in an isolated DOM with an in-memory IndexedDB.
import { Window } from 'happy-dom';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Script } from 'node:vm';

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

const webClient = await checkPageHead('index.html', [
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
]);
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
const code = read(script);
const scopes = code.match(/https:\/\/www\.googleapis\.com\/auth\/[\w./-]+/g);
assert.deepEqual([...new Set(scopes)], ['https://www.googleapis.com/auth/drive.file'], 'Google の認証範囲');

const worker = read('sw.js');
new Script(worker);
assert.ok(worker.includes(script));
for (const asset of ['assets/pdf-reader.js', 'assets/pdf-worker.js']) {
  assert.ok(worker.includes(asset));
  assert.equal(read(asset), readFileSync('dist/' + asset, 'utf8'));
}
assert.ok(!worker.includes('__REVISION__'));
const manifest = JSON.parse(read('manifest.webmanifest'));
// OS から共有された URL と本文は、アプリ内の受け口へ POST で渡す。
assert.equal(manifest.scope, './');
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
  doc.querySelector('.settings-button').click();
  await until(() => doc.querySelector('#settings-tab-social'));
  doc.querySelector('#settings-tab-social').click();
  assert.equal(doc.querySelector('.social-site'), null);
  assert.equal(
    doc.querySelector('.sharing-guide input').value,
    'https://fixture.example/test/index.html#share=',
  );
  doc.querySelector('#settings-tab-storage').click();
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
await open('?demo=1', async (doc) => assert.equal(doc.querySelectorAll('.post-card').length, 24));
await open(
  '',
  async (doc, win) => {
    assert.equal(doc.documentElement.lang, 'en');
    assert.match(doc.querySelector('.post-card').textContent, /テスト用メモ/);
    doc.querySelector('.settings-button').click();
    await until(() => doc.querySelector('#truefav-language'));
    assert.equal(doc.querySelector('#truefav-language').value, 'en');
    assert.equal(doc.querySelector('#settings-tab-general').textContent.trim(), 'General');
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
for (const [language, trash, dataTab] of [
  ['ko', '휴지통', '데이터 관리'],
  ['zh-CN', '回收站', '数据管理'],
  ['zh-TW', '資源回收筒', '資料管理'],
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
console.log(
  'Web build OK: referrer, CSP, Drive scopes, worker, icons, share, cancel, save, reopen, search, settings, demo, five languages, trash, restore and automatic backups',
);
