// 一時領域で架空のファイルだけを使う。実際のダウンロード先や普段のChromeには触れない。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const root = resolve(process.argv[2] || process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const extension = process.argv[3] || process.env.TRUEFAV_BUILD;
const origin = 'https://backup-fixture.invalid';
const desktop = { width: 1366, height: 900 };
const mobile = { width: 320, height: 680 };
const note = 'SampleCardCampusCafeteria529182';
const secret = 'FixtureBackupBookstore915079';
const errors = [];
const form = 'dialog.backup-password[open]';

async function open(context, url) {
  context.on('weberror', (e) => errors.push(e.error().message));
  await context.setOffline(true);
  await context.route(/^https?:/, (route) => {
    const at = new URL(route.request().url());
    if (at.origin === origin && /^\/(?:assets\/|icons\/)?[\w.-]+$/.test(at.pathname))
      return route.fulfill({ path: resolve(root, at.pathname.slice(1)) });
    errors.push('外部通信 ' + at.origin);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  const later = page.locator('#social-start-later');
  if (await later.isVisible()) await later.click();
  return page;
}
async function settings(page) {
  if (!(await page.locator('.settings-button').isVisible()))
    await page.locator('.breadcrumbs button').first().click();
  await page.locator('.settings-button').click();
  await page.locator('#settings-tab-data').click();
  await page.locator('#export-encrypted-backup').waitFor();
}
async function password(page, value, repeat) {
  const overlay = page.locator(form);
  const password = overlay.locator('input[type=password]');
  await password.first().fill(value);
  assert.equal(await overlay.locator('.password-hint').count(), Number(repeat !== undefined));
  if (repeat !== undefined) await password.nth(1).fill(repeat);
  const show = overlay.locator('.password-toggle').first();
  await show.click();
  assert.equal(await overlay.locator('.password-control input[type=text]').inputValue(), value);
  assert.equal(await password.count(), Number(repeat !== undefined));
  await show.click();
  assert.equal(await password.first().inputValue(), value);
  assert.equal(await overlay.evaluate((d) => d.scrollWidth <= d.clientWidth + 1), true);
  await overlay.locator('button[type=submit]').click();
}

async function create(page) {
  await page.locator('.heading-actions .add-note').click();
  await page.locator('#note-form textarea[name=memo]').fill(note);
  await page.locator('button[form=note-form][type=submit]').click();
  await page.locator('.post-grid .note-card').filter({ hasText: note }).waitFor();
  await settings(page);
  await page.evaluate(() => {
    window.showSaveFilePicker = async ({ suggestedName }) => {
      if (!/^truefav-\d{4}-\d{2}-\d{2}\.tfbackup$/.test(suggestedName))
        throw new Error('unexpected filename');
      const dir = await navigator.storage.getDirectory();
      return dir.getFileHandle('fixture.tfbackup', { create: true });
    };
  });
  const start = page.locator('#export-encrypted-backup');
  await start.click();
  await password(page, secret, 'TheSecondEntryDiffers');
  await page
    .locator(form + ' [role=alert]')
    .filter({ hasText: /\S/ })
    .waitFor();
  await page.keyboard.press('Escape');
  await start.click();
  assert.equal(
    await page
      .locator(form + ' input')
      .first()
      .inputValue(),
    '',
  );
  await password(page, secret, secret);
  const status = page.locator('#transfer-export-status:not([data-state=busy])');
  await status.waitFor();
  assert.equal(await status.getAttribute('data-state'), 'done', await status.innerText());
  const raw = await page.evaluate(async () => {
    const dir = await navigator.storage.getDirectory();
    const handle = await dir.getFileHandle('fixture.tfbackup');
    return (await handle.getFile()).text();
  });
  assert.ok(raw.startsWith('TrueFav-Backup-1 '));
  assert.ok(!raw.includes(note) && !raw.includes(secret));
  await automatic(page);
  return raw;
}

// 履歴用と持ち出し用には別のパスワードを使う。再起動しても通常の一覧は開ける。
async function automatic(page) {
  const pass = 'AutomaticFixtureOnly79104';
  const box = page.locator('.recovery-panel');
  await box.getByRole('button', { name: '自動バックアップを暗号化', exact: true }).click();
  await password(page, pass, pass);
  await box.getByText(/自動バックアップは暗号化済み/).waitFor();
  await box.locator('#automatic-backups').check();
  await box.locator('.recovery-point').first().waitFor();
  await page.reload();
  await page.locator('.post-grid .note-card').filter({ hasText: note }).waitFor();
  await page.locator('.topbar .profile-menu').click();
  await page.locator('dialog.profile-dialog[open] .profile-create').waitFor();
  assert.equal(await page.getByText('メインをロックする', { exact: true }).count(), 0);
  await page.keyboard.press('Escape');
  await page.locator('dialog.profile-dialog[open]').waitFor({ state: 'detached' });
  await settings(page);
  const entry = box.locator('input[type=password]');
  await entry.waitFor();
  assert.equal(await entry.inputValue(), '');
  assert.equal(await box.locator('.recovery-point').count(), 0);
  await entry.fill(pass);
  await box.locator('.password-toggle').click();
  assert.equal(await box.locator('.password-control input[type=text]').inputValue(), pass);
  await box.locator('button[type=submit]').click();
  await box.locator('.recovery-point').first().waitFor();
  assert.equal(await box.locator('#automatic-backups').isChecked(), true);
  console.log('PASS automatic backup encryption, independent password, unlocked library, re-entry');
}

async function restore(page, raw) {
  await settings(page);
  const sample = {
    name: 'portable.tfbackup',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(raw),
  };
  const inspect = page.locator('.backup-inspection');
  await inspect.locator('summary').click();
  await inspect.locator('input').setInputFiles(sample);
  await password(page, secret);
  await inspect.locator('[data-result=ok]').waitFor();
  assert.match(await inspect.innerText(), /カード1件/);

  const pick = page.locator('.upload-area input');
  const status = page.locator('#transfer-import-status:not([data-state=busy])');
  let approve = false,
    confirmations = 0;
  page.on('dialog', async (dialog) => {
    confirmations++;
    if (approve) await dialog.accept();
    else await dialog.dismiss();
  });
  for (const [file, passwordValue] of [
    [sample, 'IncorrectBackupPassword'],
    [{ ...sample, buffer: sample.buffer.subarray(0, sample.buffer.length - 12) }, secret],
  ]) {
    await pick.setInputFiles(file);
    await password(page, passwordValue);
    await status.waitFor();
    assert.equal(await status.getAttribute('data-state'), 'error');
    assert.equal(confirmations, 0);
    assert.equal(await page.locator('.post-grid .note-card').count(), 0);
    const result = await status.innerText();
    assert.ok(!result.includes(secret) && !result.includes(note));
  }
  await pick.setInputFiles(sample);
  await password(page, secret);
  await status.waitFor();
  assert.match(await status.innerText(), /キャンセル/);
  assert.equal(confirmations, 1);
  assert.equal(await page.locator('.post-grid .note-card').count(), 0);

  approve = true;
  await pick.setInputFiles(sample);
  await password(page, secret);
  await status.waitFor();
  assert.match(await status.innerText(), /追加 1件/);
  assert.equal(confirmations, 2);
  await page.keyboard.press('Escape');
  await page.locator('.post-grid .note-card').filter({ hasText: note }).waitFor();
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
async function web(viewport) {
  const context = await browser.newContext({
    locale: 'ja-JP',
    serviceWorkers: 'block',
    offline: true,
    viewport,
  });
  return open(context, origin + '/index.html');
}
try {
  const file = await create(await web(desktop));
  await restore(await web(mobile), file);
  assert.deepEqual(errors, []);
  console.log(
    'PASS Web: password and confirmation, cancellation, inspection, wrong password, truncation, 320px restore',
  );
  if (extension) {
    const context = await launchFixture('', resolve(extension), desktop);
    try {
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const copy = await create(await open(context, new URL('/index.html', worker.url()).href));
      await restore(await web(desktop), copy);
      assert.deepEqual(errors, []);
      console.log('PASS extension: encrypted export, restore in an isolated web browser');
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
