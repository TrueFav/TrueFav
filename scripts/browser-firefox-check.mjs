// npm run build:web の後に node scripts/browser-firefox-check.mjs を実行する。
// Firefox 標準の WebDriver BiDi を使う。geckodriver や既存のプロファイルは不要。
// インストール先が異なる場合は TRUEFAV_FIREFOX に実行ファイルのパスを指定する。
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { dirname, basename, resolve, join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

const firefox =
  process.env.TRUEFAV_FIREFOX ||
  (process.platform === 'win32' ? 'C:\\Program Files\\Mozilla Firefox\\firefox.exe' : 'firefox');
const temp = resolve(tmpdir());
const extensionPath = resolve('dist-firefox');
const manifest = JSON.parse(await readFile(join(extensionPath, 'manifest.json'), 'utf8'));
const extensionID = manifest.browser_specific_settings.gecko.id;
const extensionUUID = randomUUID();
const extensionOrigin = 'moz-extension://' + extensionUUID;

// テスト用の拡張のアドレスを固定する。ループバック以外へのHTTP通信は破棄する。
async function writePreferences(profile, proxyPort) {
  const profilePrefs = {
    'extensions.webextensions.uuids': JSON.stringify({ [extensionID]: extensionUUID }),
    'browser.shell.checkDefaultBrowser': false,
    'browser.newtabpage.enabled': false,
    'browser.startup.homepage': 'about:blank',
    'browser.startup.page': 0,
    'extensions.update.enabled': false,
    'app.update.auto': false,
    'network.proxy.type': 1,
    'network.proxy.http': '127.0.0.1',
    'network.proxy.http_port': proxyPort,
    'network.proxy.ssl': '127.0.0.1',
    'network.proxy.ssl_port': proxyPort,
    'network.proxy.no_proxies_on': '127.0.0.1,localhost',
    'datareporting.policy.dataSubmissionEnabled': false,
    'toolkit.telemetry.enabled': false,
    'intl.accept_languages': 'ja,en-US,en',
  };
  await writeFile(
    join(profile, 'user.js'),
    Object.entries(profilePrefs)
      .map(([k, v]) => 'user_pref(' + JSON.stringify(k) + ',' + JSON.stringify(v) + ');')
      .join('\n'),
  );
}

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}
async function freePort() {
  const server = createServer();
  const port = await listen(server);
  await new Promise((resolve) => server.close(resolve));
  return port;
}

// 子プロセス自身の起動通知を待つ。別のFirefoxが使っているポートには接続しない。
function waitForStartup(child, pattern) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(Error('起動を確認できませんでした ' + child.spawnfile)), 15000);
    let output = '';
    function read(chunk) {
      output = (output + chunk.toString()).slice(-4096);
      if (pattern.test(output)) finish();
    }
    function exited() {
      finish(Error('起動時に終了しました ' + child.spawnfile + ' ' + output.slice(-400)));
    }
    function finish(error) {
      clearTimeout(timer);
      child.stdout.off('data', read);
      child.stderr.off('data', read);
      child.off('exit', exited);
      child.off('error', finish);
      if (error) reject(error);
      else resolve();
    }
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.once('error', finish);
    child.once('exit', exited);
  });
}

async function stop(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  const end = once(child, 'exit');
  child.kill();
  await end;
}

// 送ったコマンドの応答と、非同期に届くコンソールエラーを分ける。
let local, ff, ws, context;
let id = 0;
const errors = [];
const calls = new Map();
async function command(method, params = {}) {
  const thisId = ++id;
  const promise = new Promise((res, rej) => {
    const timeout = setTimeout(() => rej(Error('Timed out: ' + method)), 12000);
    calls.set(thisId, (m) => {
      clearTimeout(timeout);
      if (m.type === 'success') res(m.result);
      else rej(Error([method, m.error, m.message].join(' ')));
    });
  });
  ws.send(JSON.stringify({ id: thisId, method, params }));
  return promise;
}
function handleMessage({ data }) {
  const m = JSON.parse(data);
  if (m.id !== undefined) {
    calls.get(m.id)?.(m);
    calls.delete(m.id);
  } else if (m.method === 'log.entryAdded' && m.params.level === 'error') {
    const text = String(m.params.text).slice(0, 250);
    errors.push(text);
    console.error('FF console error:', text);
  }
}
async function evaluate(expression) {
  const result = await command('script.evaluate', { expression, target: { context }, awaitPromise: true });
  if (result.type === 'exception')
    throw Error(result.exceptionDetails.text + ' in ' + expression.slice(0, 100));
  return result.result.value;
}
async function until(expression) {
  const start = Date.now();
  do {
    if (await evaluate('Boolean(' + expression + ')')) return;
    await pause(120);
  } while (Date.now() - start < 8000);
  throw Error(
    'No match ' +
      expression +
      ' at ' +
      (await evaluate('location.href+" "+document.body.innerText.slice(-320)')),
  );
}
const node = (selector) => 'document.querySelector(' + JSON.stringify(selector) + ')';
const click = async (selector) => {
  await until(node(selector));
  await evaluate(node(selector) + '.click()');
};
const fill = async (selector, text) => {
  await until(node(selector));
  await evaluate(
    '(()=>{const field=' +
      node(selector) +
      ';field.value=' +
      JSON.stringify(text) +
      ';field.dispatchEvent(new Event("input",{bubbles:true}));})()',
  );
};
const go = (url) => command('browsingContext.navigate', { context, url, wait: 'complete' });

// 実際の個人画像は使わず、ブラウザ内で作った横長のPNGを選択する。
async function chooseAuthorIcon() {
  await fill('#bookmark-form [name=author]', '山の写真家');
  await evaluate(`(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 360;
    canvas.height = 240;
    const pen = canvas.getContext('2d');
    pen.fillStyle = '#a34522';
    pen.fillRect(0, 0, 360, 240);
    const png = await new Promise(resolve => canvas.toBlob(resolve));
    const images = new DataTransfer();
    images.items.add(new File([png], 'test.png', { type: 'image/png' }));
    const picker = document.querySelector('.tf-avatar-file');
    picker.files = images.files;
    picker.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await until(node('.tf-author-preview img') + '?.naturalWidth===192');
}

async function checkAuthorHistory() {
  await until(node('.post-card .avatar img') + '?.naturalWidth===192');
  const saved = await evaluate(node('.post-card .avatar img') + '.src');
  assert.match(saved, /^data:image\/webp;base64,/);
  await click('.heading-actions .primary');
  await fill('#bookmark-form input[type=url]', 'https://example.org/second');
  await click('.tf-history-toggle');
  await click('.tf-history-pair');
  assert.equal(await evaluate(node('#bookmark-form [name=author]') + '.value'), '山の写真家');
  assert.equal(await evaluate(node('.tf-author-preview img') + '.src'), saved);
  await evaluate('document.querySelector("dialog")?.close()');
  console.log('PASS author icon conversion, persistence, history and reuse');
}

// 一覧の再描画や再読み込みをまたいで、編集内容とゴミ箱の操作を確認する。
async function testLibrary(root) {
  const memo = '旅の記録・한글・繁體中文';
  const card = node('.post-card');
  const hasMemo = card + '?.innerText.includes(' + JSON.stringify(memo) + ')';
  const selector = 'input[type=search]';
  await go(root + '/index.html');
  await until(node('.empty-state'));
  if (await evaluate('document.documentElement.lang!=="ja"')) {
    // 一時プロファイルのアプリ内だけで日本語に統一する。
    await evaluate('localStorage.setItem("truefav-language", "ja")');
    await command('browsingContext.reload', { context, wait: 'complete' });
  }
  await until(node('.empty-state'));
  await click('.heading-actions .primary');
  await fill('#bookmark-form input[type=url]', 'https://bookmark.example/qa-2026');
  await chooseAuthorIcon();
  await fill('#bookmark-form [name=memo]', memo);
  await click('dialog .button.primary');
  await until(hasMemo);
  await click('.post-card .add-tag');
  await fill('dialog .tag-input-row input', '山歩き、写真,写真');
  await click('dialog .button.primary');
  await until('document.querySelectorAll(".post-card .tag-pill").length===2');
  await click('.post-card .memo-edit');
  await fill('.post-card .memo-editor textarea', memo + '編集済');
  await click('.post-card .card-checkbox input');
  assert.equal(await evaluate(node('.post-card .memo-editor textarea') + '.value'), memo + '編集済');
  await click('.post-card .memo-editor button.primary');
  await until(card + '?.innerText.includes("編集済")');
  await command('browsingContext.reload', { context, wait: 'complete' });
  await until(hasMemo);
  assert.equal(await evaluate(card + '.innerText.includes("編集済")'), true);
  await checkAuthorHistory();
  assert.equal(await evaluate('document.querySelectorAll(".post-card .tag-pill").length'), 2);
  await fill(selector, 'ありえない検索');
  await until('!' + card);
  await fill(selector, '旅の記録');
  await until(card);
  await fill(selector, '');
  await until(hasMemo);
  await click('.post-card [aria-label="このブックマークを削除"]');
  await click('dialog .button.danger');
  await until('!' + card);
  await command('browsingContext.reload', { context, wait: 'complete' });
  await click('.trash-nav');
  await click('.trash-row .button.secondary');
  await until(hasMemo);
  await evaluate('document.querySelector("dialog")?.close()');
  await click('.settings-button');
  const extension = root.startsWith('moz-extension:');
  assert.equal(await evaluate('document.querySelectorAll(".policy-links a").length'), extension ? 4 : 6);
  for (const href of ['./about/', './about/#support']) {
    assert.equal(await evaluate('!!' + node('.policy-links a[href="' + href + '"]')), !extension);
  }
  assert.equal(
    await evaluate('!!' + node('.policy-links a[href="https://github.com/TrueFav/TrueFav"]')),
    true,
  );
  await click('#settings-tab-social');
  await until(node('#settings-panel[aria-labelledby="settings-tab-social"]'));
  await click('#settings-tab-storage');
  await until(node('.provider-panel'));
  const syncNotice = await evaluate(node('.storage-info') + '.textContent');
  assert.match(syncNotice, /AIに共有しないメモや画像も含みます/);
  const provider = await evaluate(node('.provider-panel') + '.textContent');
  assert.equal(provider.includes('すべてのHTTPSサイト'), root.startsWith('moz-extension:'));
  await click('#settings-tab-ai');
  await until(node('.mcp-export') + '?.textContent.includes("手動のJSONLバックアップ")');
  assert.match(
    await evaluate(node('.mcp-export') + '.textContent'),
    /非共有のメモや添付画像.*--tag.*--site.*--check/,
  );
  await click('#settings-tab-data');
  await until(node('#automatic-backups'));
  assert.equal(await evaluate(node('#automatic-backups') + '.checked'), false);
  await click('#automatic-backups');
  await until(node('.recovery-point'));
  await evaluate('document.querySelector("dialog")?.close()');
  console.log(
    'PASS ' +
      root.split(':')[0] +
      ' bookmark, deduped tags, multilingual note, inline editor draft, reload, reject/accept search, trash, restore, settings tabs, MCP manual export notice, automatic backup',
  );
}

// セレクトの表示値だけでなく、実際の24件の並びも確認する。
async function checkLogo() {
  const order =
    'JSON.stringify([...document.querySelectorAll(".post-card .card-checkbox input")].map(el=>el.getAttribute("aria-label")))';
  const before = await evaluate(order);
  assert.equal(JSON.parse(before).length, 24);
  const sort = node('.sort-wrap select');
  assert.equal(await evaluate(sort + '.value'), 'saved-desc');
  await evaluate(
    '(()=>{const select=' +
      sort +
      ';select.value="saved-asc";select.dispatchEvent(new Event("change",{bubbles:true}));})()',
  );
  await until(order + '!==' + JSON.stringify(before));
  await fill('input[type=search]', '存在しないキーワード');
  await until('!' + node('.post-card'));
  await click('.brand');
  await until(order + '===' + JSON.stringify(before));
  assert.equal(await evaluate(sort + '.value'), 'saved-desc');
  assert.equal(await evaluate(node('input[type=search]') + '.value'), '');
}
async function checkResponsive(root) {
  for (const lang of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW']) {
    await go(root + '/index.html?demo=1&lang=' + lang);
    await until('document.querySelectorAll(".post-card").length===24');
    assert.equal(await evaluate('document.documentElement.lang'), lang);
    await checkLogo();
    for (const width of [320, 390, 540, 1280]) {
      await command('browsingContext.setViewport', { context, viewport: { width, height: 860 } });
      await pause(160);
      const widths = await evaluate(
        'JSON.stringify([innerWidth,document.documentElement.scrollWidth,...[...document.querySelectorAll(".heading-actions button")].map(b=>b.scrollWidth-b.clientWidth)])',
      );
      const [actual, outer, ...diffs] = JSON.parse(widths);
      assert.equal(actual, width);
      assert.ok(outer <= actual && diffs.every((d) => d <= 1), 'Overflow ' + lang + ' ' + widths);
    }
  }
  console.log(
    'PASS ' +
      root.split(':')[0] +
      ' logo resets search and sort selector + order of 24 cards; 320/390/540/1280 in five languages',
  );
}

// サーバーを止めてから一覧と保守方針を開き、キャッシュだけで読めることを確認する。
async function checkOffline(origin) {
  await until('navigator.serviceWorker.controller?.state==="activated"');
  await stop(local);
  await go(origin + '/index.html?offline=1');
  await until(node('.post-card') + '?.innerText.includes("編集済")');
  await go(origin + '/privacy.html#continuity');
  await until(node('#continuity') + '?.innerText.includes("node scripts/serve-web.mjs")');
  assert.equal(await evaluate(node('#license') + '.textContent.includes("papaparse")'), true);
  assert.equal(await evaluate(node('#mit') + '.textContent.includes("TrueFav contributors")'), true);
  assert.equal(await evaluate(node('#assets') + '.textContent.includes("名称・ロゴ")'), true);
  console.log('PASS cached library and maintenance guide after stopping local Web server');
}

const profile = await mkdtemp(join(temp, 'truefav-ff-'));
const proxy = createServer((socket) => socket.destroy());
const options = { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] };
try {
  await writePreferences(profile, await listen(proxy));
  const port = await freePort();
  const origin = 'http://127.0.0.1:' + port;
  local = spawn(process.execPath, ['scripts/serve-web.mjs'], {
    ...options,
    env: { ...process.env, PORT: String(port) },
  });
  await waitForStartup(local, /http:\/\/127\.0\.0\.1:\d+\//);

  const remotePort = await freePort();
  ff = spawn(
    firefox,
    [
      '-no-remote',
      '-headless',
      '-profile',
      profile,
      '--remote-debugging-port',
      String(remotePort),
      'about:blank',
    ],
    options,
  );
  await waitForStartup(ff, new RegExp('WebDriver BiDi listening.*:' + remotePort + '\\b'));
  ws = new WebSocket('ws://127.0.0.1:' + remotePort + '/session');
  await once(ws, 'open', { signal: AbortSignal.timeout(10000) });
  ws.addEventListener('message', handleMessage);
  const session = await command('session.new', { capabilities: { alwaysMatch: { browserName: 'firefox' } } });
  console.log('Firefox', session.capabilities.browserVersion, 'TrueFav', manifest.version);
  const result = await command('browsingContext.getTree');
  context = result.contexts[0].context;
  await command('session.subscribe', { events: ['log.entryAdded'] });

  await testLibrary(origin);
  await checkResponsive(origin);
  await checkOffline(origin);
  const resultExt = await command('webExtension.install', {
    extensionData: { type: 'path', path: extensionPath },
  });
  console.log('PASS temporary extension install', resultExt);
  assert.equal(resultExt.extension, extensionID);
  context = (await command('browsingContext.create', { type: 'tab' })).context;
  await testLibrary(extensionOrigin);
  await checkResponsive(extensionOrigin);
  assert.equal(await evaluate('browser.runtime.getManifest().version'), manifest.version);
  await command('webExtension.uninstall', { extension: extensionID });
  assert.deepEqual(errors, []);
  console.log('PASS all Firefox QA');
} finally {
  await stop(local);
  if (ws?.readyState === WebSocket.OPEN) {
    await command('browser.close').catch(() => {});
  }
  ws?.close();
  if (ff?.pid && ff.exitCode === null && ff.signalCode === null) {
    await Promise.race([once(ff, 'exit'), pause(3000, undefined, { ref: false })]);
    await stop(ff);
  }
  proxy.close();
  if (dirname(profile) === temp && /^truefav-ff-[A-Za-z0-9]{6}$/.test(basename(profile))) {
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch((e) =>
      console.warn(e.message),
    );
  }
}
