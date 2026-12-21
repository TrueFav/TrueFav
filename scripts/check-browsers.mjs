import { hasCaptureAdapter } from '../src/integrations/available.ts';
import { readFile, readdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { browserManifest } from './browser-targets.mjs';

const read = (path) => readFile(path, 'utf8');
const base = JSON.parse(await read('dist/manifest.json'));
assert.equal(base.version, JSON.parse(await read('package.json')).version);

// 生成元の設定が変わっても、全ブラウザで同時に権限が広がったことを検出する。
const driveFile = 'https://www.googleapis.com/auth/drive.file';

function checkPermissions(manifest, target) {
  const required = ['storage', 'activeTab', 'scripting', 'contextMenus'];
  if (target !== 'safari') required.push('identity');
  if (target === 'chrome') required.push('sidePanel');
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual([...manifest.permissions].sort(), required.sort(), target + ' 必須権限');
  assert.deepEqual(
    manifest.side_panel,
    target === 'chrome' ? { default_path: 'side-panel.html' } : undefined,
    target + ' サイドパネル',
  );
  assert.equal(manifest.action.default_popup, undefined);

  // サイトへの追加アクセスは利用者が選んだときだけ。Safari は宣言する欄が異なる。
  const sites = ['http://*/*', 'https://*/*'];
  const optional = target === 'safari' ? 'optional_permissions' : 'optional_host_permissions';
  const unused = target === 'safari' ? 'optional_host_permissions' : 'optional_permissions';
  assert.deepEqual([...(manifest[optional] ?? [])].sort(), sites, target + ' 任意権限');
  for (const key of [unused, 'host_permissions', 'web_accessible_resources']) {
    assert.equal(manifest[key], undefined, target + ' ' + key);
  }
  assert.deepEqual(
    manifest.externally_connectable,
    target === 'chrome'
      ? {
          ids: ['ankmedfilgmajalmkfegjchpecmkneja'],
          matches: ['https://truefav.github.io/', 'https://truefav.github.io/index.html'],
        }
      : undefined,
    target + ' メッセージ送信を許可するWebページ',
  );

  assert.deepEqual(
    manifest.content_scripts,
    hasCaptureAdapter('x')
      ? [
          {
            matches: ['https://x.com/*', 'https://twitter.com/*'],
            js: ['content.js'],
            run_at: 'document_idle',
          },
        ]
      : undefined,
    target + ' 自動実行するサイトとスクリプト',
  );
  assert.deepEqual(
    manifest.content_security_policy,
    {
      extension_pages: "script-src 'self'; object-src 'none'; base-uri 'none'",
    },
    target + ' 拡張ページの CSP',
  );

  // 未登録のビルドには oauth2 欄がない。登録時は Chrome のみファイル単位で許可する。
  if (manifest.oauth2 !== undefined) {
    assert.equal(target, 'chrome');
    assert.match(manifest.oauth2.client_id, /^[\w-]+\.apps\.googleusercontent\.com$/);
    assert.deepEqual(manifest.oauth2.scopes, [driveFile]);
  }
}

async function checkDriveBundle(dir) {
  // クライアント ID が空でも、同梱の同期ライブラリに全ドライブ権限が残らないことを確認する。
  const html = await read(dir + '/index.html');
  const script = html.match(/<script [^>]*src="\.\/(assets\/[\w.-]+\.js)"/)?.[1];
  assert.ok(script, dir + ' 管理画面のスクリプト');
  const code = await read(dir + '/' + script);
  const scopes = code.match(/https:\/\/www\.googleapis\.com\/auth\/[\w./-]+/g);
  assert.deepEqual([...new Set(scopes)], [driveFile], dir + ' Google の認証範囲');
}

for (const target of ['chrome', 'chromium', 'firefox', 'safari']) {
  const dir = target === 'chrome' ? 'dist' : 'dist-' + target;
  const manifest = JSON.parse(await read(dir + '/manifest.json'));
  assert.deepEqual(manifest, target === 'chrome' ? base : browserManifest(base, target));
  checkPermissions(manifest, target);
  await checkDriveBundle(dir);
  for (const [asset, source] of [
    ['pdf-reader.js', 'pdf.min.mjs'],
    ['pdf-worker.js', 'pdf.worker.min.mjs'],
  ]) {
    assert.equal(
      await read(dir + '/assets/' + asset),
      await read('node_modules/pdfjs-dist/legacy/build/' + source),
      dir + ' ' + asset,
    );
  }
  const notices = await read(dir + '/THIRD_PARTY_LICENSES.txt');
  assert.ok(notices.includes('pdfjs-dist '));
  assert.ok(notices.includes('@stacksjs/ts-webp ') && notices.includes('Chris Breuer'));

  // Chrome 向けの手動設定資料は、通常の設定画面から切り離して同梱する。
  const hasGuide = target === 'chrome';
  const files = await readdir(dir);
  for (const name of ['setup.html', 'setup-en.html', 'setup.css']) {
    assert.equal(files.includes(name), hasGuide, dir + '/' + name);
  }
  for (const name of ['side-panel.html', 'side-panel.js', 'side-panel.css']) {
    assert.equal(files.includes(name), target === 'chrome', dir + '/' + name);
    if (target === 'chrome') assert.ok((await readFile(dir + '/' + name)).length, name);
  }
  if (target === 'chrome') {
    const panel = await read(dir + '/side-panel.html');
    assert.match(panel, /<script\b[^>]*\bsrc="(?:\.\/)?side-panel\.js"/);
    assert.match(panel, /<link\b[^>]*\bhref="(?:\.\/)?side-panel\.css"/);
    assert.doesNotMatch(
      await read(dir + '/side-panel.js'),
      /https:\/\/www\.googleapis\.com\/auth\/drive["']/,
    );
  }

  for (const name of ['LICENSE.txt', 'ASSETS.md']) {
    assert.equal(await read(dir + '/' + name), await read(name), dir + '/' + name);
  }
  assert.equal(await read(dir + '/privacy.html'), await read('dist/privacy.html'));

  const background = manifest.background.service_worker ?? manifest.background.scripts[0];
  assert.equal(background, 'background.js');
  if (target === 'firefox' || target === 'safari') {
    assert.ok(!manifest.key && !manifest.background.service_worker);
  }
  if (target === 'firefox') assert.ok(manifest.browser_specific_settings.gecko.id);
  for (const path of [
    'index.html',
    'review.html',
    'review.js',
    'THIRD_PARTY_LICENSES.txt',
    ...Object.values(manifest.icons),
    'content.js',
  ]) {
    assert.ok((await readFile(dir + '/' + path)).length, dir + '/' + path);
  }
  const clicked = [],
    tabs = [],
    panels = [],
    commands = [],
    externalListeners = [],
    events = { addListener() {}, removeListener() {} };
  let panelEnabled = false;
  const api = {
    runtime: {
      id: 'test',
      getURL: (name) => target + '-extension://test/' + name,
      getManifest: () => manifest,
      onInstalled: events,
      onMessage: events,
      onMessageExternal: { addListener: (fn) => externalListeners.push(fn) },
    },
    permissions: { onRemoved: events },
    storage: {
      local: {
        get(key, callback) {
          const settings = { 'truefav:side-panel:action': panelEnabled };
          if (callback) {
            assert.equal(key, 'truefav:side-panel:action');
            callback(settings);
          } else return Promise.resolve(settings);
        },
      },
      onChanged: events,
    },
    // APIが存在する派生ブラウザでも、Chrome版として同梱していない場合は開かない。
    sidePanel: { open: async ({ windowId }) => panels.push(windowId) },
    action: { onClicked: { addListener: (fn) => clicked.push(fn) } },
    tabs: {
      onUpdated: events,
      onRemoved: events,
      query: async () => [],
      create: async (tab) => tabs.push(tab),
    },
    ...(target === 'safari'
      ? {}
      : {
          contextMenus: { onClicked: events },
          commands: { onCommand: { addListener: (fn) => commands.push(fn) } },
        }),
  };
  const globals =
    target === 'firefox' || target === 'safari' ? { browser: api, chrome: {} } : { chrome: api };
  runInNewContext(await read(dir + '/' + background), {
    ...globals,
    URL,
    console,
    TextEncoder,
    TextDecoder,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    AbortController,
    crypto,
  });
  assert.equal(clicked.length, 1);
  await clicked[0]({ windowId: 3 });
  assert.equal(tabs[0].url, api.runtime.getURL('index.html'));
  assert.equal(panels.length, 0);
  panelEnabled = true;
  await clicked[0]({ windowId: 4 });
  assert.equal(externalListeners.length, target === 'chrome' ? 1 : 0);
  if (target === 'chrome') {
    const receive = externalListeners[0];
    const reply = () => assert.fail('Unexpected external response');
    assert.equal(receive('truefav.new-tab.pins', { url: 'https://truefav.github.io/' }, reply), false);
    assert.equal(receive('truefav.new-tab.pins', { id: 'other' }, reply), false);
  }
  assert.deepEqual(panels, target === 'chrome' ? [4] : []);
  assert.equal(tabs.length, target === 'chrome' ? 1 : 2);
  console.log(dir, 'manifest, permissions, CSP, Drive scopes, files and simulated toolbar action OK');
}
