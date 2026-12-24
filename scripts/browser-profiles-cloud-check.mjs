// node scripts/browser-profiles-cloud-check.mjs [Web版フォルダー]
// 独立した2端末とメモリ内のDropboxでプロファイル選択と暗号化した往復を確認する。
import { profileDropbox } from './profile-test-cloud.mjs';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(process.argv[2] || process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const origin = 'https://profiles.invalid';
const folder = '/TrueFav-Profiles';
const name = '観察記録';
const password = 'FixtureCloudPassword2026';
const first = 'PrivatePhotoJournal224209';
const edited = 'UpdatedCloudJournal871356';
const control = (device) => 'PublicNotebookOfDevice' + device;
const ignored = { version: 1, id: randomUUID(), name: '未選択の一覧' };
const errors = [];
let blockUpload = false;
let heldUpload;
let resumeUpload;
const suspended = new Promise((resolve) => {
  heldUpload = resolve;
});
const resume = new Promise((resolve) => {
  resumeUpload = resolve;
});
// 配布物と一致する公開用アプリキーのみ使用。トークン・利用者情報はすべて架空。
const config = JSON.parse(await readFile('truefav.config.json', 'utf8'));
const account = {
  provider: 'dropbox',
  address: 'profile-test@example.invalid',
  accountId: 'dbid:simulated',
  clientId: config.dropboxAppKey?.trim(),
  token: 'mock-only-token',
  expiresAt: Date.now() + 3600000,
};
assert.ok(account.clientId, 'Dropboxの公開用アプリキーを指定したWeb版で実行してください');
const accountKey = createHash('sha256')
  .update(JSON.stringify([account.provider, account.accountId]))
  .digest('hex');

const {
  put,
  events,
  respond: forward,
} = profileDropbox(origin, account.token, {
  beforeRead(metadata) {
    assert.ok(!metadata.name.startsWith(ignored.id + '.') || metadata.name.endsWith('.profile'));
  },
  async block(device, path) {
    if (device !== 'A' || !blockUpload || !path.endsWith('.data')) return false;
    heldUpload();
    await resume;
    return true;
  },
  beforeWrite(path, text) {
    assert.ok(!path.includes(ignored.id));
    for (const marker of [
      first,
      edited,
      password,
      control('A'),
      control('B'),
      account.address,
      account.token,
    ])
      assert.ok(!text.includes(marker), 'クラウドへの平文送信');
    if (path.endsWith('.data')) assert.match(text, /^1\.[A-Za-z0-9+/]{16}\.[A-Za-z0-9+/]+=*$/);
    else {
      assert.ok(path.endsWith('.profile'));
      const descriptor = JSON.parse(text);
      assert.equal(descriptor.name, name);
      assert.ok(descriptor.lock.proof && descriptor.lock.salt);
    }
  },
});
put(folder + '/' + ignored.id + '.profile', JSON.stringify(ignored));
put(folder + '/' + ignored.id + '.' + randomUUID() + '.data', 'never read unselected data');

async function respond(device, route) {
  const url = new URL(route.request().url());
  if (url.origin === origin && /^\/(?:assets\/|icons\/)?[\w.-]+$/.test(url.pathname))
    return route.fulfill({ path: resolve(root, url.pathname.slice(1)) });
  return forward(device, route);
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});

async function device(id) {
  const context = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    locale: 'ja-JP',
    offline: true,
    serviceWorkers: 'block',
  });
  context.on('weberror', (e) => errors.push(e.error().message));
  await context.route('**/*', async (route) => {
    try {
      await respond(id, route);
    } catch (error) {
      errors.push(error.message);
      await route.abort().catch(() => {});
    }
  });
  // Chromiumの通信記録で省略されるBlobを、試験用の転送時だけ同じバイト列にする。
  await context.addInitScript(() => {
    const original = window.fetch;
    window.fetch = async (url, options) => {
      if (url === 'https://content.dropboxapi.com/2/files/upload' && options?.body instanceof Blob)
        options = { ...options, body: await options.body.arrayBuffer() };
      return original(url, options);
    };
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const session = await context.newCDPSession(page);
  await session.send('WebAuthn.enable', { enableUI: false });
  await session.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
      hasPrf: true,
    },
  });
  const menu = page.locator('.topbar .profile-menu');
  const entry = page.locator('.profile-entry[data-name="' + name + '"] .profile-open');
  const unlock = page.locator('.profile-unlock');
  const exit = page.locator('.topbar .profile-exit');
  const cards = page.locator('.post-grid .note-card');
  const dialog = page.locator('dialog[open]');
  const transfers = (action) =>
    events.filter((row) => row.device === id && row.action === action && row.name.endsWith('.data'));
  async function note(text, edit = false) {
    if (edit) await cards.getByRole('button', { name: 'メモを編集', exact: true }).click();
    else await page.locator('.heading-actions .add-note').click();
    await page.locator('#note-form textarea[name=memo]').fill(text);
    await page.locator('button[form=note-form][type=submit]').click();
    await page.locator('#note-form').waitFor({ state: 'detached' });
    await only(text);
  }
  async function only(text) {
    await cards.filter({ hasText: text }).waitFor();
    assert.equal(await cards.count(), 1);
  }
  async function enter() {
    await entry.click();
    await unlock.waitFor();
    if (id === 'B' && !transfers('read').length) {
      await unlock.locator('[name=password]').fill('WrongFixturePassword');
      await unlock.locator('[type=submit]').click();
      await unlock.locator('[role=alert]').filter({ hasText: /\S/ }).waitFor();
      assert.deepEqual(transfers('read'), []);
    }
    await unlock.locator('[name=password]').fill(password);
    await unlock.locator('[type=submit]').click();
    await exit.waitFor();
    await status();
  }
  async function status(sync = false) {
    await menu.click();
    const button = dialog.getByRole('button', { name: '今すぐ同期', exact: true });
    if (sync) await button.click();
    await dialog
      .locator('.profile-caption')
      .filter({ hasText: /最終同期/ })
      .waitFor();
    await dialog.locator('button:enabled').filter({ hasText: '今すぐ同期' }).waitFor();
    await dialog.getByRole('button', { name: '閉じる', exact: true }).last().click();
    await dialog.waitFor({ state: 'detached' });
  }
  async function home() {
    await exit.click();
    await only(control(id));
    assert.equal(await page.getByText(first, { exact: true }).count(), 0);
    assert.equal(await page.getByText(edited, { exact: true }).count(), 0);
  }
  await page.goto(origin + '/index.html');
  await page.locator('.empty-state').waitFor();
  await note(control(id));
  await page.evaluate(
    async ({ account, accountKey }) => {
      const db = await new Promise((resolve, reject) => {
        const opening = indexedDB.open('truefav');
        opening.onsuccess = () => resolve(opening.result);
        opening.onerror = () => reject(opening.error);
      });
      const tx = db.transaction('meta', 'readwrite');
      tx.objectStore('meta').put(account, 'truefav:profile-account:' + accountKey);
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
      });
      db.close();
    },
    { account, accountKey },
  );
  await menu.click();
  await page.locator('.profile-account').waitFor();
  async function enroll(remove = false) {
    await menu.click();
    const row = page.locator('.profile-entry[data-name="' + name + '"]');
    const setup = row.locator('.profile-device-setup');
    const forget = row.locator('.profile-device-remove');
    await (remove ? forget : setup).click();
    const form = row.locator('.profile-device-form');
    if (!remove) await form.locator('input[type=password]').fill(password);
    await form.locator('button[type=submit]').click();
    await (remove ? setup : forget).waitFor();
    await page.keyboard.press('Escape');
  }
  return { page, menu, entry, enter, note, home, status, only, transfers, enroll };
}

try {
  const a = await device('A');
  const form = a.page.locator('.profile-create');
  await form.locator('[name=profileName]').fill(name);
  await form.locator('[name=account]').selectOption(accountKey);
  await form.locator('[name=lock]').check();
  await form.locator('[name=password]').fill(password);
  await form.locator('[name=confirm]').fill(password);
  await form.locator('[type=submit]').click();
  const main = a.page.locator('.profile-entry.active');
  const extra = a.page.locator('.profile-entry[data-name="' + name + '"]');
  const summary = extra.locator('.profile-sync-summary');
  const checkbox = extra.locator('.profile-options .profile-check input');
  await summary.filter({ hasText: 'この一覧を開くと同期します' }).waitFor();
  await main.locator('.profile-sync-summary').filter({ hasText: 'この端末ではオフ' }).waitFor();
  await main.locator('.profile-backup-warning').filter({ hasText: '同期とは別' }).waitFor();
  await checkbox.uncheck();
  await summary.filter({ hasText: 'この端末ではオフ' }).waitFor();
  await checkbox.check();
  await summary.filter({ hasText: 'この一覧を開くと同期します' }).waitFor();
  assert.doesNotMatch(await main.innerText(), /Dropbox|最終同期/);
  await a.enter();
  await a.note(first);
  await a.status(true);
  assert.ok(a.transfers('write').length);
  const file = a.transfers('write').at(-1).name;
  await a.home();

  const b = await device('B');
  await b.page.locator('.profile-account button').first().click();
  const pick = b.page.locator('dialog[open] .profile-check');
  const chosen = pick.filter({ hasText: name }).locator('input');
  assert.equal(await chosen.isChecked(), false);
  assert.equal(await pick.filter({ hasText: ignored.name }).locator('input').isChecked(), false);
  await chosen.check();
  assert.ok(
    events.some((row) => row.device === 'B' && row.action === 'read' && row.name.endsWith('.profile')),
  );
  assert.deepEqual(b.transfers('read'), []);
  await b.page.locator('dialog[open]').getByRole('button', { name: '選択を反映', exact: true }).click();
  await b.entry.waitFor();
  assert.deepEqual(b.transfers('read'), []);
  assert.equal(await b.page.locator('.profile-entry[data-name="' + ignored.name + '"]').count(), 0);
  await b.enter();
  await b.only(first);
  assert.ok(b.transfers('read').some((row) => row.name === file));
  await b.note(edited, true);
  await b.status(true);
  assert.ok(b.transfers('write').length);
  const secondFile = b.transfers('write').at(-1).name;
  assert.notEqual(file, secondFile);
  await b.home();
  await a.menu.click();
  await a.enter();
  await a.only(edited);
  assert.ok(a.transfers('read').some((row) => row.name === secondFile));
  await a.home();

  // Aの送信が止まっている間にBが同じカードを編集する。
  await a.menu.click();
  await a.enter();
  await b.menu.click();
  await b.enter();
  const local = 'OfflineEditOnDeviceA';
  const remote = 'ParallelEditOnDeviceB';
  blockUpload = true;
  await a.note(local, true);
  const waitForUpload = a.page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/upload'));
  await a.menu.click();
  await a.page.getByRole('button', { name: '今すぐ同期', exact: true }).click();
  await waitForUpload;
  await Promise.race([
    suspended,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Upload was not blocked')), 10000).unref()),
  ]);
  await b.note(remote, true);
  await b.status(true);
  await b.home();
  // 端末時刻だけを進め、送信中の自動ロックを確認。再起動後に平文が残らない。
  await a.page.evaluate(() => {
    const now = Date.now();
    Date.now = () => now + 6 * 60_000;
    window.dispatchEvent(new Event('focus'));
  });
  await a.only(control('A'));
  resumeUpload();
  blockUpload = false;
  assert.equal(await a.page.getByText(local).count(), 0);
  await a.menu.click();
  await a.entry.click();
  await a.page.locator('.profile-unlock [name=password]').fill(password);
  await a.page.locator('.profile-unlock [type=submit]').click();
  await a.only(local);
  await a.menu.click();
  const conflicts = a.page.locator('dialog[open] .profile-choice');
  await conflicts.filter({ hasText: remote }).waitFor();
  assert.deepEqual(await conflicts.allTextContents(), [local, remote]);
  await a.page.getByRole('button', { name: '端末のメモを残す' }).click();
  await a.page.locator('dialog[open] button:enabled').filter({ hasText: '今すぐ同期' }).waitFor();
  await a.page.locator('dialog[open]').getByRole('button', { name: '閉じる', exact: true }).last().click();
  await a.home();
  await b.menu.click();
  await b.enter();
  await b.only(local);
  await b.home();
  // 閉じる前に退避した編集中の下書きはそのプロファイルだけで復元する。
  await b.menu.click();
  await b.enter();
  const bForm = b.page.locator('#note-form');
  const draft = 'DraftBeforeReload';
  await b.page.locator('.heading-actions .add-note').click();
  await bForm.locator('textarea').fill(draft);
  await bForm.locator('.memo-draft-status[data-state=saved]').waitFor();
  await b.page.reload();
  await b.only(control('B'));
  await b.page.locator('.heading-actions .add-note').click();
  assert.equal(await bForm.locator('textarea').inputValue(), '');
  assert.equal(await bForm.locator('.memo-draft-restore').count(), 0);
  await b.page.keyboard.press('Escape');
  await b.menu.click();
  await b.enter();
  await b.page.locator('.heading-actions .add-note').click();
  await bForm.locator('.memo-draft-restore').click();
  assert.equal(await bForm.locator('textarea').inputValue(), draft);
  await b.page.keyboard.press('Escape');
  await b.home();
  assert.deepEqual(errors, []);
  await a.enroll();
  await b.enroll();
  await a.enroll(true);
  await a.menu.click();
  await a.entry.click();
  await a.page.locator('.profile-unlock input[type=password]').waitFor();
  assert.equal(await a.page.locator('.profile-device-unlock:visible').count(), 0);
  await b.menu.click();
  await b.entry.click();
  await b.page.locator('.profile-device-unlock').click();
  await b.only(local);
  await b.home();
  assert.deepEqual(errors, []);
  console.log('PASS paired virtual authenticators, device A removed while B still unlocks the same profile');
  console.log(
    'PASS transfer interrupted by auto-lock, conflicting edits, selection on both devices and protected draft after reload',
  );
  console.log(
    'PASS Web: offline Dropbox, separate main libraries, selected encrypted profile, no download before unlock, two-way note edit',
  );
} catch (error) {
  console.error('profile cloud', events, errors);
  throw error;
} finally {
  await browser.close();
}
