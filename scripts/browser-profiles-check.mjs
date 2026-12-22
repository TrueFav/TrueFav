// node scripts/browser-profiles-check.mjs [Web版フォルダー] [Chrome拡張版フォルダー]
// 使い捨てのオフライン環境専用。架空のメモで切り替え・再ロック・保存先の分離を確認する。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const root = resolve(process.argv[2] || process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const extension = process.argv[3] || process.env.TRUEFAV_BUILD;
const origin = 'https://profiles.invalid';
const desktop = { width: 1366, height: 900 };
const main = 'GardenChecklist029418';
const ordinary = 'WorkshopSupplies548193';
const secret = 'WatercolorNotebook627830';
const password = 'FixtureOnly2026ClearSky';

// 画面を隠すだけになっていないか、通常のブラウザAPIが保持する値を確認する。
// 調べたデータ自体は画面外に取り出さず、対照のメイン用メモと保護対象の有無だけを返す。
async function checkStorage(page) {
  const result = await page.evaluate(
    async ({ main, secret, password }) => {
      const found = { control: false, privateText: false, password: false, vault: false };
      function inspect(text) {
        if (text.includes(main)) found.control = true;
        if (text.includes(secret)) found.privateText = true;
        if (text.includes(password)) found.password = true;
      }
      async function scan(value) {
        if (typeof value === 'string') return inspect(value);
        if (!value || typeof value !== 'object') return;
        if (value instanceof Blob) return inspect(await value.text());
        if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer)
          return inspect(new TextDecoder().decode(value));
        for (const [key, item] of Object.entries(value)) {
          inspect(key);
          await scan(item);
        }
      }
      const read = (req) =>
        new Promise((resolve, reject) => {
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
      await scan(localStorage);
      await scan(sessionStorage);
      if (globalThis.chrome?.runtime?.id) {
        await scan(await chrome.storage.local.get(null));
        if (chrome.storage.session) await scan(await chrome.storage.session.get(null));
      }
      for (const { name } of await indexedDB.databases()) {
        const db = await read(indexedDB.open(name));
        try {
          for (const store of db.objectStoreNames) {
            const data = db.transaction(store).objectStore(store);
            const [keys, rows] = await Promise.all([read(data.getAllKeys()), read(data.getAll())]);
            if (name === 'truefav-profile-vaults' && store === 'vaults' && rows.length > 0)
              found.vault = true;
            await scan(keys);
            await scan(rows);
          }
        } finally {
          db.close();
        }
      }
      return found;
    },
    { main, secret, password },
  );
  assert.deepEqual(result, { control: true, privateText: false, password: false, vault: true });
}

async function check(context, url) {
  const errors = [];
  context.on('weberror', (error) => errors.push(error.error().message));
  await context.route(/^https?:/, (route) => {
    const target = new URL(route.request().url());
    if (target.origin === origin && /^\/(?:assets\/|icons\/)?[\w.-]+$/.test(target.pathname))
      return route.fulfill({ path: resolve(root, target.pathname.slice(1)) });
    errors.push('外部通信 ' + target.origin);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const menu = page.locator('.topbar .profile-menu');
  const exit = page.locator('.topbar .profile-exit');
  const form = page.locator('.profile-create');
  const unlock = page.locator('.profile-unlock');
  const entry = (name) => page.locator('.profile-entry[data-name="' + name + '"] .profile-open');
  const cards = page.locator('.post-grid .note-card');
  async function width() {
    const overflow = await page.evaluate(() =>
      [...document.querySelectorAll('html, dialog[open], .profile-create, .profile-unlock, .profile-entry')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className || el.tagName),
    );
    assert.deepEqual(overflow, [], page.viewportSize().width + 'px');
  }
  async function only(text) {
    if (text) await cards.filter({ hasText: text }).waitFor();
    else await page.locator('.empty-state').waitFor();
    assert.equal(await cards.count(), text ? 1 : 0);
    for (const other of [main, ordinary, secret]) {
      if (text !== other) assert.equal(await page.getByText(other, { exact: true }).count(), 0);
    }
    await width();
  }
  async function add(text) {
    await page.locator('.heading-actions .add-note').click();
    await page.locator('#note-form textarea[name=memo]').fill(text);
    await page.locator('button[form=note-form][type=submit]').click();
    await page.locator('#note-form').waitFor({ state: 'detached' });
    await only(text);
  }
  async function create(name, locked = false) {
    await menu.click();
    await form.locator('[name=profileName]').fill(name);
    if (locked) {
      await form.locator('[name=lock]').check();
      await form.locator('[name=password]').fill(password);
      await form.locator('[name=confirm]').fill(password);
    }
    await width();
    await form.locator('button[type=submit]').click();
    await entry(name).waitFor();
    await width();
    if (url.startsWith(origin))
      await page.screenshot({ path: 'test-results/profile-' + (locked ? 'mobile' : 'desktop') + '.png' });
  }
  async function enter(name, locked = false) {
    if (!(await entry(name).isVisible())) await menu.click();
    await entry(name).click();
    if (locked) {
      await unlock.waitFor();
      await width();
      const pass = unlock.locator('[name=password]');
      assert.equal(await pass.getAttribute('type'), 'password');
      assert.equal(await pass.inputValue(), '');
      await pass.fill('WrongPassword02446');
      await unlock.locator('button[type=submit]').click();
      await unlock.locator('[role=alert]').filter({ hasText: /\S/ }).waitFor();
      assert.equal(await page.getByText(secret, { exact: true }).count(), 0);
      if (url.startsWith(origin))
        await page.screenshot({ path: 'test-results/profile-unlock-' + page.viewportSize().width + '.png' });
      await pass.fill(password);
      await unlock.locator('button[type=submit]').click();
    }
    await exit.waitFor();
    const rect = await exit.boundingBox();
    assert.ok(
      rect && rect.x >= 0 && rect.x + rect.width <= page.viewportSize().width + 1,
      'ロックして戻るボタン',
    );
  }
  async function home() {
    await exit.click();
    await menu.waitFor();
    await only(main);
  }

  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  const later = page.locator('#social-start-later');
  if (await later.isVisible()) await later.click();
  await add(main);
  await create('習いごと');
  await enter('習いごと');
  await only();
  await add(ordinary);
  await home();
  await page.setViewportSize({ width: 320, height: 820 });
  await create('個人用', true);
  await enter('個人用', true);
  await only();
  await add(secret);
  await home();
  await checkStorage(page);
  await enter('習いごと');
  await only(ordinary);
  await home();
  await page.setViewportSize(desktop);
  await enter('個人用', true);
  await only(secret);
  // 架空の保存先で、メインのAI共有先・受信箱と同じファイルを指定しても上書きしない。
  await page.evaluate(async () => {
    const dir = await navigator.storage.getDirectory();
    const handle = await dir.getFileHandle('fixture.jsonl', { create: true });
    const box = await dir.getFileHandle('fixture-inbox.jsonl', { create: true });
    const open = indexedDB.open('truefav');
    await new Promise((resolve, reject) => {
      open.onsuccess = resolve;
      open.onerror = reject;
    });
    const db = open.result;
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put({ handle, inbox: { handle: box }, state: {} }, 'truefav-mcp-export');
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = reject;
    });
    db.close();
    const targets = [handle, box];
    window.showSaveFilePicker = async () => targets.shift();
  });
  await page.locator('.heading-actions').getByText('データを取り込む').click();
  for (const button of ['本文を含めてバックアップ', 'オフライン閲覧用HTMLを保存']) {
    await page.getByRole('button', { name: button }).click();
    await page
      .getByText(/MCP用ファイルへの上書きを防ぐ/)
      .first()
      .waitFor();
  }
  assert.deepEqual(
    await page.evaluate(async () => {
      const dir = await navigator.storage.getDirectory();
      const sizes = [];
      for (const name of ['fixture.jsonl', 'fixture-inbox.jsonl']) {
        sizes.push((await (await dir.getFileHandle(name)).getFile()).size);
      }
      const open = indexedDB.open('truefav');
      await new Promise((resolve, reject) => {
        open.onsuccess = resolve;
        open.onerror = reject;
      });
      const db = open.result;
      const tx = db.transaction('meta', 'readwrite');
      tx.objectStore('meta').delete('truefav-mcp-export');
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onabort = reject;
      });
      db.close();
      return sizes;
    }),
    [0, 0],
  );
  await page.keyboard.press('Escape');
  // 画面を放置した場合も、手動ロックと同じくメインに戻り、再表示にはパスワードを要求する。
  await page.evaluate(() => {
    const later = Date.now() + 6 * 60_000;
    Date.now = () => later;
    window.dispatchEvent(new Event('focus'));
  });
  await only(main);
  await enter('個人用', true);
  await only(secret);
  await page.reload();
  await only(main);
  await checkStorage(page);
  assert.deepEqual(errors, []);
  console.log(
    'PASS',
    new URL(url).protocol,
    'main, local, encrypted, wrong password, idle lock, 320px lock, reload, native storage, MCP backup guard',
  );
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  await check(
    await browser.newContext({ viewport: desktop, locale: 'ja-JP', offline: true, serviceWorkers: 'block' }),
    origin + '/index.html',
  );
} finally {
  await browser.close();
}
if (extension) {
  const context = await launchFixture('', resolve(extension), desktop);
  try {
    await context.setOffline(true);
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await check(context, new URL('/index.html', worker.url()).href);
  } finally {
    await context.close();
  }
}
