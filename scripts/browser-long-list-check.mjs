// 架空の動画を並べた一覧で、繰り返しスクロール後のメモリ・応答時間・解放を調べる。
// 外部接続は禁止し、iframeとサムネイルもテスト用データに差し替える。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const [width = 390, count = 240, passes = 2] = process.argv.slice(2, 5).map(Number);
const target = process.argv[5] ?? 'web';
assert(['web', 'extension', 'android'].includes(target));
assert([width, count, passes].every(Number.isInteger));
assert([390, 1366].includes(width) && count >= 60 && count <= 600 && passes >= 1 && passes <= 6);
const android = target === 'android';
const extension = target === 'extension';
const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const origin = android ? 'https://localhost' : 'https://truefav.invalid';
const androidHost = 'https://io.github.truefav.mobile';
const list = android ? '#cards' : '.post-grid';
const viewport = { width, height: 780 };
const round = (value) => Math.round(value * 10) / 10;
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return round((sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2);
};

// CDPで列挙したこのブラウザのプロセスだけを合計する。部分値を全体値として報告しない。
async function browserPss(cdp) {
  if (process.platform !== 'linux') return null;
  const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
  let kib = 0;
  for (const proc of processInfo) {
    try {
      const value = readFileSync('/proc/' + proc.id + '/smaps_rollup', 'utf8').match(/^Pss:\s+(\d+)/m);
      if (!value) return null;
      kib += Number(value[1]);
    } catch {
      return null;
    }
  }
  return round(kib / 1024);
}

// アプリ版の検証環境でのみ、端末側の表示許可とローカル再生ページを模擬する。
async function prepareAndroid(tab) {
  const { bridge } = await import('../mobile/widget-test-bridge.mjs');
  const source = readFileSync(process.env.TRUEFAV_MOBILE_HTML || 'mobile/dist/index.html', 'utf8');
  const body = source.replace("frame-src 'none';", 'frame-src ' + androidHost + '/youtube/;');
  assert.notEqual(body, source);
  await tab.addInitScript({
    content:
      "if (window === window.top && location.origin === 'https://localhost') { (" +
      bridge.toString() +
      ')("android");(' +
      function (host) {
        window.widget.launch = { action: 'resume' };
        const native = window.Capacitor.nativePromise;
        window.Capacitor.nativePromise = async (plugin, method, request) => {
          if (request.op === 'inlineEmbeds') return { value: host };
          if (request.op === 'notifications') return { value: { enabled: false, permitted: false } };
          return native(plugin, method, request);
        };
      }.toString() +
      ')(' +
      JSON.stringify(androidHost) +
      '); }',
  });
  return body;
}

const context = extension
  ? await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), viewport, { offline: true })
  : undefined;
const browser =
  context?.browser() ??
  (await chromium.launch({
    executablePath: process.env.TRUEFAV_CHROME || undefined,
    proxy: { server: 'http://127.0.0.1:1' },
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  }));

const errors = [];
const players = [];
let posters = 0;
try {
  const tab = context
    ? await context.newPage()
    : await browser.newPage({
        viewport,
        locale: 'ja-JP',
        offline: true,
        serviceWorkers: 'block',
        isMobile: width < 600,
        hasTouch: width < 600,
      });
  tab.setDefaultTimeout(9000);
  const cdp = await tab.context().newCDPSession(tab);
  const browserCdp = await browser.newBrowserCDPSession();

  tab.on('pageerror', (err) => errors.push(err.message));
  let startUrl = origin;
  if (context) {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    startUrl = new URL('/index.html', worker.url()).href;
    // テスト用の拡張ページ内だけで、YouTubeへのアクセス許可を取得済みとする。
    await tab.addInitScript(() => {
      if (location.protocol !== 'chrome-extension:') return;
      const contains = chrome.permissions.contains.bind(chrome.permissions);
      chrome.permissions.contains = (permission, ...args) =>
        permission.origins?.length === 1 && permission.origins[0] === 'https://www.youtube.com/*'
          ? Promise.resolve(true)
          : contains(permission, ...args);
    });
  }
  const mobileHtml = android && (await prepareAndroid(tab));
  const playerOrigin = android
    ? androidHost
    : extension
      ? 'https://www.youtube.com'
      : 'https://www.youtube-nocookie.com';
  await tab.route(/^https?:/, (route) => {
    const url = new URL(route.request().url());
    if (mobileHtml && url.href === origin + '/')
      return route.fulfill({ contentType: 'text/html', body: mobileHtml });
    if (target === 'web' && url.origin === origin) {
      const file = url.pathname.slice(1) || 'index.html';
      if (!/^(?:(?:assets|icons)\/)?[\w-][\w.-]*$/.test(file)) return route.abort();
      return route.fulfill({ path: resolve(root, file) });
    }
    if (url.hostname === 'i.ytimg.com') {
      posters++;
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#77a"/></svg>',
      });
    }
    if (url.origin === playerOrigin && url.pathname.startsWith(android ? '/youtube/' : '/embed/')) {
      players.push(url.pathname);
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>Local fixture</title><p>Player</p><canvas width="640" height="360"></canvas><script>const c=document.querySelector("canvas").getContext("2d"); c.fillStyle="#234";c.fillRect(0,0,640,360);</script>',
      });
    }
    return route.abort();
  });
  await tab.goto(startUrl);
  await tab.locator(android ? '#start' : '.empty-state').waitFor();
  await tab.evaluate(async (count) => {
    localStorage.setItem('truefav.cardPreview.v1.youtube', 'allow');
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('truefav');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction('posts', 'readwrite');
    for (let i = 0; i < count; i++) {
      const savedAt = new Date(1700000000000 + i).toISOString();
      const clip = 'sample_' + String(i).padStart(4, '0');
      tx.objectStore('posts').put({
        kind: 'bookmark',
        id: 'mock-' + i,
        url: 'https://youtu.be/' + clip,
        title: 'Video ' + i,
        text: '',
        pageImage: 'https://i.ytimg.com/vi/' + clip + '/hqdefault.jpg',
        tags: [],
        savedAt,
        updatedAt: savedAt,
      });
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, count);
  await tab.reload();
  const cards = tab.locator(list + ' truefav-preview[data-site=youtube]');
  await tab
    .locator(android ? '#cards article' : '.post-grid .post-card')
    .first()
    .waitFor();
  await tab.waitForTimeout(240);
  await cards
    .first()
    .locator('.embed-inline')
    .evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await cards.first().locator('iframe').waitFor();
  await tab.waitForTimeout(550);

  while ((await cards.count()) < count) {
    const previous = await cards.count();
    await tab.locator(android ? '#cards button.more' : '.load-more-area button').evaluate((el) => el.click());
    assert.ok((await cards.count()) > previous);
  }
  await tab.waitForTimeout(500);
  const order = await cards.evaluateAll((els) =>
    els
      .map((el, index) => {
        const r = el.getBoundingClientRect();
        return { index, y: Math.round(r.top), x: Math.round(r.left) };
      })
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map((r) => r.index),
  );

  const start = Date.now();
  async function sample(phase, timings = []) {
    const { frames, visible } = await tab.evaluate((list) => {
      const all = [...document.querySelectorAll(list + ' iframe')];
      return {
        frames: all.length,
        visible: all.filter((el) => {
          const r = el.getBoundingClientRect();
          return r.bottom > 0 && r.top < innerHeight;
        }).length,
      };
    }, list);
    const result = {
      phase,
      elapsedMs: Date.now() - start,
      frames,
      visible,
      requests: players.length,
      unique: new Set(players).size,
      posters,
      browserPssMiB: await browserPss(browserCdp),
      jsHeapMiB: round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576),
    };
    if (timings.length) {
      result.scrollMedianMs = median(timings);
      result.scrollP95Ms = round([...timings].sort((a, b) => a - b)[Math.ceil(timings.length * 0.95) - 1]);
    }
    console.log(JSON.stringify(result));
    return result;
  }
  console.log(JSON.stringify({ target, width, count, passes, version: browser.version() }));
  await sample('start');
  for (let pass = 1; pass <= passes; pass++) {
    const timings = [];
    for (const index of order) {
      // 画面内の順番で1枚ずつ移動し、描画機会を1回挟んだ次のフレームまでの時間を測る。
      const card = cards.nth(index);
      timings.push(
        await card.evaluate(async (el) => {
          const start = performance.now();
          el.querySelector('.embed-inline').scrollIntoView({ block: 'center', behavior: 'instant' });
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          return performance.now() - start;
        }),
      );
      await card.locator('iframe').waitFor({ state: 'attached' });
      await tab.waitForTimeout(70);
    }
    await tab.waitForTimeout(500);
    const snapshot = await sample('pass' + pass, timings);
    assert.equal(snapshot.unique, count);
    assert.ok(snapshot.visible > 0 && snapshot.frames - snapshot.visible <= 6);
  }
  // 実時間で解放を待つ。強制GCの数字は通常の値と混ぜない。
  await tab.waitForTimeout(31_000);
  const idle = await sample('idle');
  assert.equal(idle.frames, idle.visible);
  await cdp.send('HeapProfiler.collectGarbage');
  await sample('collected');
  await cards
    .first()
    .locator('.embed-automatic')
    .evaluate((button) => button.click());
  await tab.waitForTimeout(450);
  assert.equal((await sample('disabled')).frames, 0);
  assert.deepEqual(errors, []);
} finally {
  if (context) await context.close();
  else await browser.close();
}
