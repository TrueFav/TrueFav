// node scripts/browser-profiles-drive-check.mjs [Web版フォルダー]
// 同じ模擬Driveを使う2端末。外部通信、実際の認証情報、常用ブラウザは使わない。
import { profileDrive } from './profile-test-cloud.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(process.argv[2] || process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const origin = 'https://profiles.invalid';
const api = 'https://www.googleapis.com';
const client = 'qa-profiles.apps.googleusercontent.com';
const html = (await readFile(resolve(root, 'index.html'), 'utf8')).replace(
  /<meta name="truefav-google-client" content="[^"]*">/,
  '<meta name="truefav-google-client" content="' + client + '">',
);
assert.ok(html.includes(client));
const password = 'FixtureOnly082355';
const plain = 'Bookshelf420582';
const secret = 'Watercolor690317';
const errors = [];
const mock = profileDrive(origin, 'fixture-profile-account');
const { content, reads, drive } = mock;

async function device(browser) {
  const context = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    locale: 'ja-JP',
    offline: true,
    serviceWorkers: 'block',
  });
  context.setDefaultTimeout(12000);
  context.on('weberror', (error) => errors.push(error.error().message));
  await context.route('**/*', async (route) => {
    const target = new URL(route.request().url());
    try {
      if (target.origin === api) return await drive(route, target);
      if (target.origin === origin && target.pathname === '/index.html')
        return await route.fulfill({ contentType: 'text/html', body: html });
      if (target.origin === origin && /^\/(?:assets\/|icons\/)?[\w.-]+$/.test(target.pathname))
        return await route.fulfill({ path: resolve(root, target.pathname.slice(1)) });
      throw new Error('外部通信 ' + target.origin);
    } catch (error) {
      errors.push(error.message);
      await route.abort();
    }
  });
  const page = await context.newPage();
  // Playwrightの通信記録からBlobの中身が省かれる場合に備え、同じバイト列で送る。
  await page.addInitScript((api) => {
    const send = window.fetch.bind(window);
    window.fetch = async (url, init) => {
      if (String(url).startsWith(api + '/upload/') && init?.body instanceof Blob)
        init = { ...init, body: await init.body.arrayBuffer() };
      return send(url, init);
    };
  }, api);
  await page.goto(origin + '/index.html');
  await page.locator('.empty-state').waitFor();
  const later = page.locator('#social-start-later');
  if (await later.isVisible()) await later.click();
  const account = await page.evaluate(async () => {
    const provider = 'googledrive',
      accountId = 'fixture-user';
    const bytes = new TextEncoder().encode(JSON.stringify([provider, accountId]));
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const id = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('truefav');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('meta', 'readwrite');
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
      tx.objectStore('meta').put(
        {
          provider,
          accountId,
          address: 'fixture@example.invalid',
          clientId: document.querySelector('meta[name="truefav-google-client"]').content,
          token: 'fixture-profile-account',
          expiresAt: Date.now() + 3600000,
        },
        'truefav:profile-account:' + id,
      );
    });
    db.close();
    return id;
  });
  const menu = page.locator('.topbar .profile-menu');
  const entry = (name) => page.locator('.profile-entry[data-name="' + name + '"] .profile-open');
  const cards = page.locator('.post-grid .note-card');
  const exit = page.locator('.topbar .profile-exit');
  async function enter(name, locked) {
    await entry(name).click();
    if (locked) {
      const unlock = page.locator('.profile-unlock');
      await unlock.locator('[name=password]').fill(password);
      await unlock.locator('button[type=submit]').click();
    }
    await exit.waitFor();
  }
  async function create(name, text, locked = false) {
    await menu.click();
    const form = page.locator('.profile-create');
    await form.locator('[name=profileName]').fill(name);
    await form.locator('select[name=account]').selectOption(account);
    if (locked) {
      await form.locator('[name=lock]').check();
      await form.locator('[name=password]').fill(password);
      await form.locator('[name=confirm]').fill(password);
    }
    await form.locator('button[type=submit]').click();
    await enter(name, locked);
    await page.locator('.empty-state').waitFor();
    await page.locator('.heading-actions .add-note').click();
    await page.locator('#note-form textarea[name=memo]').fill(text);
    await page.locator('button[form=note-form][type=submit]').click();
    await cards.filter({ hasText: text }).waitFor();
    assert.equal(await cards.count(), 1);
    await menu.click();
    const sync = page.locator('dialog[open] button:enabled').filter({ hasText: '今すぐ同期' });
    await sync.click();
    await sync.waitFor();
    await page.locator('dialog[open] .profile-caption').filter({ hasText: '最終同期' }).waitFor();
    await page.getByRole('button', { name: '閉じる', exact: true }).last().click();
    await exit.click();
    await menu.waitFor();
    await page.locator('.empty-state').waitFor();
  }
  return { context, page, entry, menu, cards, create, enter };
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  const first = await device(browser);
  await first.create('読書', plain);
  await first.create('秘密', secret, true);
  await first.context.close();
  assert.equal(content.size, 4);
  const descriptors = [...content].filter(([f]) => f.endsWith('.profile')).map(([, raw]) => JSON.parse(raw));
  assert.equal(descriptors.length, 2);
  function snapshot(name) {
    const { id } = descriptors.find((d) => d.name === name);
    assert.ok(content.has(id + '.profile'));
    const file = [...content.keys()].find((f) => f.startsWith(id + '.') && f.endsWith('.data'));
    assert.ok(file && reads.includes(file));
    return file;
  }
  const ordinaryFile = snapshot('読書');
  const lockedFile = snapshot('秘密');
  assert.notEqual(ordinaryFile, lockedFile);
  assert.deepEqual(
    JSON.parse(content.get(ordinaryFile)).posts.map((p) => p.memo),
    [plain],
  );
  assert.match(content.get(lockedFile), /^1\./);
  for (const raw of content.values()) assert.ok(!raw.includes(password) && !raw.includes(secret));

  reads.length = 0;
  const second = await device(browser);
  const { page, menu, entry, cards } = second;
  await menu.click();
  await page.locator('.profile-account').getByRole('button', { name: 'この端末で選ぶ' }).click();
  await page.locator('dialog[open] label.profile-check').filter({ hasText: '秘密' }).locator('input').check();
  await page.getByRole('dialog').getByRole('button', { name: '選択を反映' }).click();
  await entry('秘密').waitFor();
  assert.equal(await entry('読書').count(), 0);
  assert.ok(reads.length >= 2 && reads.every((name) => name.endsWith('.profile')));
  await second.enter('秘密', true);
  await cards.filter({ hasText: secret }).waitFor();
  assert.equal(await cards.count(), 1);
  assert.ok(reads.includes(lockedFile) && !reads.includes(ordinaryFile));
  // クラウドが認証切れを返したとき、変更は端末に残し、次のオンライン復帰で送信する。
  await cards.getByRole('button', { name: 'メモを編集', exact: true }).click();
  const changed = 'DriveOfflineRevision';
  await page.locator('#note-form textarea').fill(changed);
  mock.expireNextRead = true;
  await page.locator('#note-form button[type=submit],button[form=note-form][type=submit]').first().click();
  await cards.filter({ hasText: changed }).waitFor();
  await menu.click();
  const status = page.locator('dialog[open] .profile-caption').first();
  const sync = page.locator('dialog[open] button:enabled').filter({ hasText: '今すぐ同期' });
  await sync.click();
  await status.filter({ hasText: /認証|接続/ }).waitFor();
  assert.equal(mock.expireNextRead, false);
  assert.equal(content.size, 4);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await sync.waitFor();
  await status.filter({ hasText: /最終同期/ }).waitFor();
  assert.equal(content.size, 5);
  for (const raw of content.values()) assert.ok(!raw.includes(changed));
  await second.context.close();
  console.log('PASS simulated Drive authorization failure followed by online recovery');
  assert.deepEqual(errors, []);
  console.log(
    'PASS profiles Drive · shared account, independent snapshots, encrypted recovery on another device',
  );
} finally {
  if (errors.length) console.error(errors);
  await browser.close();
}
