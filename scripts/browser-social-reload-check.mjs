import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

// OneDrive でもファイル種別を個別に確認し、読み取り専用属性を引き継がない。
async function copyExtension(source, destination) {
  await mkdir(destination, { recursive: true });
  for (const name of await readdir(source)) {
    const input = join(source, name);
    const output = join(destination, name);
    assert.equal(await realpath(input), input, 'Test build must not contain links');
    const info = await stat(input);
    if (info.isDirectory()) await copyExtension(input, output);
    else if (info.isFile()) await writeFile(output, await readFile(input));
  }
}

async function setSite(ui, site, enabled) {
  await ui.getByLabel(site + 'と連携', { exact: true }).setChecked(enabled);
  await ui.getByText(site + (enabled ? 'の連携を開始しました' : 'の連携を停止しました')).waitFor();
}

async function checkSites(ui, pixivEnabled) {
  const scripts = await ui.evaluate(() => chrome.scripting.getRegisteredContentScripts());
  const registered = scripts.filter((s) => s.id.startsWith('truefav-social-')).flatMap((s) => s.matches);
  assert.deepEqual(registered, pixivEnabled ? ['https://www.pixiv.net/*'] : []);
  assert.equal(await ui.getByLabel('pixivと連携').isChecked(), pixivEnabled);
  assert.equal(await ui.getByLabel('YouTubeと連携').isChecked(), false);
}

async function checkReview(page) {
  await page.bringToFront();
  await page.locator('button').click();
  const panel = page.locator('#truefav-capture-panel');
  await panel.waitFor();

  // エラー表示も同じ枠を使う。閉じた Shadow DOM の中に保存ボタンが一つあることを確認する。
  const session = await page.context().newCDPSession(page);
  const { nodes } = await session.send('Accessibility.getFullAXTree');
  await session.detach();
  const saves = nodes.filter((node) => node.role?.value === 'button' && node.name?.value === '保存する');
  assert.equal(saves.length, 1, '保存確認は一度だけ表示する');
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'detached' });
}

const root = await mkdtemp(join(tmpdir(), 'truefav-social-reload-'));
let ctx;
try {
  const extension = join(root, 'extension');
  await copyExtension(await realpath(process.argv[2] || process.env.TRUEFAV_BUILD || 'dist'), extension);
  const file = join(extension, 'manifest.json');
  const manifest = JSON.parse(await readFile(file, 'utf8'));
  // 一時コピーでは両サイトの権限を維持し、利用者のオン・オフだけを変える。
  manifest.host_permissions = ['https://www.pixiv.net/*', 'https://www.youtube.com/*'];
  await writeFile(file, JSON.stringify(manifest));
  ctx = await launchFixture(join(root, 'profile'), extension, { width: 1366, height: 920 });
  await ctx.route(/^https?:/, (route) => route.abort());
  const worker = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  const index = new URL('/index.html', worker.url()).href;
  const browser = await ctx.browser().newBrowserCDPSession();

  async function openSettings() {
    const ui = await ctx.newPage();
    await ui.goto(index);
    assert.equal(await ui.evaluate(() => chrome.runtime.getManifest().version_name), manifest.version_name);
    await ui.getByRole('button', { name: '設定とデータ管理' }).click();
    await ui.getByRole('tab', { name: 'SNS連携' }).click();
    for (const site of ['pixiv', 'YouTube']) {
      await ui.locator('input[aria-label="' + site + 'と連携"]:enabled').waitFor();
    }
    return ui;
  }

  async function reloadExtension(ui, version, expectPixiv) {
    await ui.close();
    manifest.version_name = version;
    await writeFile(file, JSON.stringify(manifest));
    await browser.send('Extensions.loadUnpacked', { path: extension });
    // 設定画面を開く前に、バックグラウンドだけで復元したことを確かめる。
    const probe = await ctx.newPage();
    await probe.goto(new URL('/setup.html', index).href);
    if (expectPixiv)
      await probe.waitForFunction(
        async () =>
          (await chrome.scripting.getRegisteredContentScripts()).some(
            (s) => s.id === 'truefav-social-www.pixiv.net',
          ),
        undefined,
        { timeout: 7000 },
      );
    await probe.close();
    return openSettings();
  }

  const ui = await openSettings();
  await setSite(ui, 'pixiv', true);
  await setSite(ui, 'YouTube', true);
  await setSite(ui, 'YouTube', false);
  await checkSites(ui, true);

  const page = await ctx.newPage();
  const artwork = 'https://www.pixiv.net/artworks/101';
  await page.route(artwork, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta charset="utf-8"><main>
        <button data-ga4-label="bookmark_button" onclick="this.style.color='#ff4060'">
          <svg width="32" height="32" fill="currentColor"><path d="M16 29L4 17C-4 6 9 0 16 8C23 0 36 6 28 17Z"/></svg>
        </button></main>`,
    }),
  );
  await page.goto(artwork);
  await page.waitForTimeout(500);
  const original = await page.evaluate(() => performance.timeOrigin);

  // 更新前から開いていたタブと、更新後に読み込んだページの両方で確認する。
  const restored = await reloadExtension(ui, 'qa-restored', true);
  await checkSites(restored, true);
  assert.equal(await page.evaluate(() => performance.timeOrigin), original, '作品タブを勝手に更新しない');
  await checkReview(page);
  await page.reload();
  await page.waitForTimeout(500);
  await checkReview(page);

  // 停止後にもう一度更新しても、権限が残っているだけでは連携しない。
  await restored.bringToFront();
  await setSite(restored, 'pixiv', false);
  await checkSites(restored, false);
  const disabled = await reloadExtension(restored, 'qa-disabled', false);
  await checkSites(disabled, false);
  await page.bringToFront();
  await page.reload();
  await page.waitForTimeout(500);
  await page.locator('button').click();
  await page.waitForTimeout(1000);
  assert.equal(await page.locator('#truefav-capture-panel').count(), 0);
  console.log('PASS: 連携を復元し、既存・新規ページで保存確認を表示。明示的にオフにした連携は復元しない。');
} finally {
  await ctx?.close();
  await rm(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 });
}
