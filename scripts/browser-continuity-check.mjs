// 第1引数は現行版の展開先。第2引数に旧版の展開先を渡すと、旧版からの移行も試す。
// 配布物に含まれるサーバーと、実際の画面から書き出した JSONL だけを使う。
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

function release(directory) {
  const root = resolve(directory);
  const { version } = JSON.parse(readFileSync(resolve(root, 'truefav/manifest.json'), 'utf8'));
  assert.ok(version, 'Missing release version in ' + root);
  return { root, version };
}

if (!process.argv[2]) throw Error('Pass the current release directory and optionally a previous one');
const current = release(process.argv[2]);
const previous = process.argv[3] ? release(process.argv[3]) : undefined;
const policy = readFileSync(resolve(current.root, 'web-dist/privacy.html'), 'utf8');
for (const folder of ['truefav', 'edge-brave', 'firefox', 'safari-source']) {
  assert.equal(readFileSync(resolve(current.root, folder, 'privacy.html'), 'utf8'), policy);
}

// 旧版のサーバーはバックアップ作成後に停止する。復元時には現行版だけを起動する。
async function withPreview({ root, version }, run) {
  const port = String(40000 + Math.floor(Math.random() * 10000));
  const url = 'http://127.0.0.1:' + port + '/';
  const server = spawn(process.execPath, ['scripts/serve-web.mjs'], {
    cwd: root,
    windowsHide: true,
    env: { ...process.env, PORT: port },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const closed = once(server, 'close');

  try {
    await Promise.race([
      once(server.stdout, 'data'),
      closed.then(() => {
        throw Error('Preview failed for ' + version);
      }),
    ]);
    return await run(url);
  } finally {
    if (server.exitCode === null && server.signalCode === null) server.kill();
    await closed;
  }
}

// 環境ごとに IndexedDB・キャッシュ・ダウンロードを分離し、失敗時にも破棄する。
async function withProfile(run) {
  const context = await browser.newContext({ locale: 'ja-JP', acceptDownloads: true });
  context.setDefaultTimeout(10000);
  try {
    return await run(await context.newPage());
  } finally {
    await context.close();
  }
}

async function settings(page) {
  await page.locator('.settings-button').click();
  await page.locator('.policy-links').waitFor();
  const source = page.locator('.policy-links a[href="https://github.com/TrueFav/TrueFav"]');
  assert.match(await source.innerText(), /GitHub/);
  assert.equal(await source.getAttribute('rel'), 'noopener noreferrer');
}

async function openGuide(page, id) {
  const [guide] = await Promise.all([
    page.context().waitForEvent('page', { timeout: 8000 }),
    page.locator('.policy-links a[href$="#' + id + '"]').click(),
  ]);
  await guide.locator('#' + id + ' h1').waitFor({ timeout: 8000 });
  assert.equal(new URL(guide.url()).hash, '#' + id);
  assert.match(await guide.locator('#continuity').textContent(), /node scripts\/serve-web\.mjs/);
  assert.match(await guide.locator('#privacy').textContent(), /Google Drive/);
  assert.match(await guide.locator('#license').textContent(), /papaparse/);
  const mit = readFileSync(resolve(current.root, 'LICENSE.txt'), 'utf8').split(/\r?\n----\r?\n/)[0];
  assert.equal(await guide.locator('#mit').textContent(), mit.replaceAll('\r\n', '\n').trim());
  assert.match(await guide.locator('#assets').textContent(), /名称・ロゴ/);
  assert.match(await guide.locator('#assets').textContent(), /make-demo-video\.py/);
  await guide.setViewportSize({ width: 320, height: 660 });
  assert.ok(await guide.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await guide.close();
}

async function exportBackup(page, url, version) {
  await page.addInitScript(() => {
    window.showSaveFilePicker = undefined;
  });
  const share = new URLSearchParams({ share: 'https://example.org/move', title: '移行用' });
  await page.goto(url + 'index.html#' + share);
  const memo = '移行テスト・' + version;
  await page.locator('#bookmark-form [name=memo]').fill(memo);
  await page.getByRole('dialog').getByRole('button', { name: '保存する', exact: true }).click();
  await page.locator('.post-card').getByText(memo).waitFor();

  await settings(page);
  await page.locator('#settings-tab-data').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: '本文を含めてバックアップ' }).click(),
  ]);
  assert.match(download.suggestedFilename(), /\.jsonl$/);
  return { version, memo, buffer: readFileSync(await download.path()) };
}

async function restoreBackup(page, url, { version, memo, buffer }) {
  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.context().setOffline(true);
  await page.reload();

  await settings(page);
  await openGuide(page, 'continuity');
  await page.locator('#settings-tab-data').click();
  page.once('dialog', (dialog) => dialog.accept());
  await page
    .locator('.upload-area input')
    .setInputFiles({ name: 'restore.jsonl', mimeType: 'application/x-ndjson', buffer });

  const restored = page.locator('.post-card').getByText(memo);
  await restored.waitFor();
  await page.reload();
  await restored.waitFor();
  assert.equal(await page.locator('.post-card').count(), 1);
  console.log(
    `PASS: TrueFav ${version} -> ${current.version}, offline JSONL restore in a fresh profile and reload.`,
  );
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.TRUEFAV_CHROME });
try {
  let oldBackup;
  if (previous) {
    oldBackup = await withPreview(previous, (url) =>
      withProfile((page) => exportBackup(page, url, previous.version)),
    );
  }

  // 旧版が指定された場合も、現行版同士の復元試験は省略しない。
  await withPreview(current, async (url) => {
    // 配布物付属のサーバーでも翻訳ページと各言語の画像を開けること。
    assert.equal((await fetch(url + 'languages.css')).status, 200);
    for (const lang of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW']) {
      const path = lang === 'ja' ? '' : lang + '/';
      for (const [page, image] of [
        ['about/', 'gallery.png'],
        ['guide/', 'search.png'],
      ]) {
        const address = url + page + path;
        assert.ok((await (await fetch(address)).text()).includes('<html lang="' + lang + '">'), address);
        assert.equal((await fetch(address + image, { method: 'HEAD' })).status, 200);
      }
    }
    assert.equal((await fetch(url + 'guide/unknown/')).status, 404);
    const backup = await withProfile((page) => exportBackup(page, url, current.version));
    await withProfile((page) => restoreBackup(page, url, backup));
    if (oldBackup) await withProfile((page) => restoreBackup(page, url, oldBackup));
  });

  await withProfile(async (demo) => {
    await demo.context().setOffline(true);
    const html = resolve(current.root, 'TrueFav-demo-' + current.version + '.html');
    await demo.goto(pathToFileURL(html).href);
    // 単体デモでは、埋め込んだ動画が外部通信なしで再生できることも確認する。
    await demo.locator('.demo-term').getByText('Instagram', { exact: true }).click();
    await demo.getByRole('button', { name: 'リールを再生' }).click();
    const video = demo.locator('video.instagram-sample');
    await video.waitFor();
    assert.equal(await video.evaluate((clip) => clip.src.startsWith('data:video/mp4;base64,')), true);
    await demo.waitForFunction(() => document.querySelector('video.instagram-sample')?.currentTime > 0.1);
    const dimensions = await video.evaluate((clip) => [clip.videoWidth, clip.videoHeight, clip.duration]);
    assert.deepEqual(dimensions, [432, 768, 5]);
    await demo.keyboard.press('Escape');
    await video.waitFor({ state: 'detached' });

    await settings(demo);
    await openGuide(demo, 'license');
    for (const lang of ['en', 'ko', 'zh-CN', 'zh-TW']) {
      await demo.goto(pathToFileURL(html).href + '?lang=' + lang);
      await settings(demo);
      await openGuide(demo, 'privacy-' + lang);
    }
  });
  console.log(`PASS: packaged ${current.version}, offline MIT notice, asset terms and demo video.`);
} finally {
  await browser.close();
}
