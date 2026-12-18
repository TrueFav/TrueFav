// ビルド済みのWeb版に異なるキャッシュ識別子を付けて同じURLで順に返す。
// 本当のサービスワーカーを使い、更新を押したタブだけが切り替わることを確認する。
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const output = resolve('test-results/web-update');
const html = await readFile(resolve(root, 'index.html'), 'utf8');
const worker = await readFile(resolve(root, 'sw.js'), 'utf8');
const revision = /const cacheName = prefix \+ "([0-9a-f]+)"/.exec(worker)?.[1];
assert.ok(revision, 'Web版をビルドしてから実行してください。');
const previous = (revision.startsWith('0') ? '1' : '0') + revision.slice(1);
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};
let serving = previous;
const server = createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' || req.headers.host !== '127.0.0.1:' + server.address().port) throw Error();
    const file = /^\/app\/((?:(?:assets|icons)\/)?[\w-]+\.\w+)$/.exec(req.url)?.[1];
    const type = file && mime[extname(file)];
    if (!type) throw Error();
    let body;
    if (file === 'sw.js') body = worker.replace(revision, serving);
    else if (file === 'index.html')
      body = html.replace('<head>', '<head><meta name="fixture-build" content="' + serving + '">');
    else body = await readFile(resolve(root, file));
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});

const notice = (page) => page.locator('#web-update-notice');
const apply = (page) => page.locator('#web-update-apply');
const build = (page) => page.locator('meta[name="fixture-build"]').getAttribute('content');
const card = (page, memo) => page.locator('.post-card').filter({ hasText: memo });

async function checkOffer(page) {
  await notice(page).waitFor();
  assert.equal(await build(page), previous);
  assert.match(await notice(page).innerText(), /新しいバージョンがあります/);
  assert.equal((await apply(page).innerText()).trim(), '更新');
  assert.ok(await apply(page).isEnabled());
}

async function capture(page, width) {
  await page.setViewportSize({ width, height: 850 });
  await page.mouse.move(1, 1);
  await page.screenshot({ path: resolve(output, 'update-' + width + '.png'), animations: 'disabled' });
  for (const part of [notice(page), page.locator('#web-update-message'), apply(page)]) {
    const box = await part.boundingBox();
    assert.ok(box && box.x >= -1 && box.x + box.width <= width + 1, width + 'pxで通知が画面の外に出ています');
    assert.ok(box.y >= -1 && box.y + box.height <= 851, '更新通知が表示範囲外です');
    assert.ok(await part.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  }
}

async function update(page, memo) {
  await checkOffer(page);
  const url = page.url();
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.request().isNavigationRequest() && r.url() === url),
    apply(page).click(),
  ]);
  assert.ok(response.fromServiceWorker());
  await page.locator('meta[name="fixture-build"][content="' + revision + '"]').waitFor({ state: 'attached' });
  await card(page, memo).waitFor();
  assert.equal(await page.locator('.post-card').count(), 1);
  assert.equal(await notice(page).isVisible(), false);
}

const errors = [];
let browser;
try {
  await mkdir(output, { recursive: true });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const scope = origin + '/app/';
  const url = scope + 'index.html';
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.TRUEFAV_CHROME || undefined,
    proxy: { server: 'http://127.0.0.1:1', bypass: '127.0.0.1' },
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  });
  const context = await browser.newContext({ locale: 'ja-JP', reducedMotion: 'reduce' });
  context.setDefaultTimeout(12000);
  context.on('weberror', (error) => errors.push(error.error().message));
  await context.route('**/*', (route) => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    errors.push('外部への通信が発生しました');
    return route.abort();
  });

  // 初回のインストールでは更新を案内しない。保存後、別のタブで同じカードのメモを編集する。
  const page = await context.newPage();
  const memo = '窓際の席を予約する';
  const draft = '来週の木曜日に電話する';
  const share = new URLSearchParams({ share: 'https://example.invalid/cafe', title: '駅前の喫茶店' });
  await page.goto(url + '#' + share);
  await page.locator('#bookmark-form textarea[name=memo]').fill(memo);
  await page.getByRole('button', { name: '保存する', exact: true }).click();
  await card(page, memo).waitFor();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  assert.equal(await notice(page).isVisible(), false);
  const other = await context.newPage();
  await other.goto(url);
  await card(other, memo).getByRole('button', { name: 'ブックマークを編集' }).click();
  const editor = other.locator('#bookmark-form textarea[name=memo]');
  await editor.fill(draft);

  // 更新検出時と、準備完了後に開き直したときの両方で案内が出る。
  await page.bringToFront();
  serving = revision;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await checkOffer(page);
  assert.equal(
    await page.evaluate(async () => (await navigator.serviceWorker.ready).waiting?.state),
    'installed',
  );
  await notice(page).getByRole('button', { name: 'あとで更新する' }).click();
  assert.equal(await notice(page).isVisible(), false);
  await page.reload();
  await card(page, memo).waitFor();
  await checkOffer(page);
  // 検索で非表示になった書きかけのメモも、更新で失わない。
  await page.locator('.post-card .memo-edit').click();
  const note = page.locator('.memo-editor textarea');
  await note.fill('書きかけのメモ');
  const search = page.locator('input[type=search]').first();
  await search.fill('見つからない文字列');
  await page.locator('.search-empty').waitFor();
  assert.equal(await note.count(), 0);
  await apply(page).click();
  await page.locator('.toast').filter({ hasText: '編集を保存' }).waitFor();
  await checkOffer(page);
  await search.fill('');
  assert.equal(await note.inputValue(), '書きかけのメモ');
  await note.press('Escape');
  await page.locator('.toast').waitFor({ state: 'hidden' });
  for (const width of [1280, 390, 320]) await capture(page, width);
  await update(page, memo);

  // 更新を押さなかったタブは古い画面のまま作業でき、保存した後に同じボタンで切り替えられる。
  await other.bringToFront();
  assert.equal(await build(other), previous);
  assert.equal(await editor.inputValue(), draft);
  await other.getByRole('button', { name: '保存する', exact: true }).click();
  await card(other, draft).waitFor();
  await update(other, draft);
  assert.equal(await notice(page).isVisible(), false);
  assert.deepEqual(await page.evaluate(() => caches.keys()), ['truefav:' + scope + ':' + revision]);
  assert.deepEqual(errors, []);
  console.log('PASS: two-tab Web update, draft and saved memo, waiting worker, 1280/390/320px.');
} finally {
  await browser?.close();
  server.close();
}
