// 架空データを取り込み、書き出したHTMLだけを別のオフライン環境で開く。
import assert from 'node:assert/strict';
import { shortcutFixture } from './shortcut-fixture.mjs';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { cardLink } from '../src/lib/markdown-links.ts';
import { attached } from '../tests/image-fixture.ts';
import { launchFixture } from './extension-fixture.mjs';
import { sampleRecord } from './sample-library.mjs';

const origin = 'https://truefav.invalid';
const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const desktop = { width: 1280, height: 900 };
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const literal = '</script><img data-not-markup src="https://images.example/cover"> & \\u003c';
const noteUrl = 'https://notes.truefav.invalid/12345678-1234-4567-8123-123456789012';
const noteIdentity = { id: 'web-' + sha256(noteUrl), savedAt: sampleRecord(2).savedAt };
const noteText =
  '## 水筒と帽子🍃\n- [x] 買い物\n![[地図.png|80]]\n![外部](https://images.example/remote)\n' + literal;
const noteImages = { images: [{ ...attached().images[0], source: '地図.png' }] };
const articleText = '川沿いの遊歩道にある\n青いベンチ。' + literal;
const article = {
  text: articleText,
  truncated: false,
  updatedAt: sampleRecord(0).updatedAt,
  digest: sha256('0' + articleText),
};
const rows = [
  {
    post: {
      ...sampleRecord(0),
      title: '水辺の地図',
      memo: '**川辺** [[準備|持ち物を確認]] ' + cardLink(noteIdentity),
      tags: ['散歩'],
      attachments: attached(),
      pageImage: 'https://images.example.org/remote.jpg',
    },
    pin: 2,
    article,
  },
  {
    post: {
      ...sampleRecord(1),
      text: '木漏れ日の写真',
      memo: '**プレーンテキスト**',
      tags: ['写真'],
      media: [{ type: 'image', url: 'https://images.example.org/post.jpg' }],
    },
    pin: 1,
  },
  {
    post: {
      ...sampleRecord(2),
      ...noteIdentity,
      url: noteUrl,
      title: '',
      text: '',
      memo: noteText,
      notePath: '遠足/持ち物.md',
      noteAliases: ['準備'],
      attachments: noteImages,
      tags: ['散歩'],
    },
  },
].sort((a, b) => a.post.id.localeCompare(b.post.id));

function backup() {
  const header = { app: 'TrueFav', format: 'library', version: 1, exportedAt: article.updatedAt };
  const lines = [header, ...rows].map((row) => JSON.stringify(row));
  const hash = lines.reduce((prev, line) => sha256(prev + line + '\n'), '');
  lines.push(JSON.stringify({ end: true, count: rows.length, articles: 1, hash }));
  return Buffer.from(lines.join('\n') + '\n');
}

async function download(page, button) {
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
  return { name: file.suggestedFilename(), buffer: await readFile(await file.path()) };
}

async function webPage() {
  const page = await browser.newPage({ locale: 'ja-JP', serviceWorkers: 'block' });
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || !/^\/(?:assets\/|icons\/)?[\w.-]+$/.test(url.pathname)) return route.abort();
    return route.fulfill({ path: resolve(root, url.pathname.slice(1)) });
  });
  return page;
}

async function restore(page, url, buffer, html = false) {
  page.setDefaultTimeout(10000);
  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  await page.locator('.settings-button').click();
  await page.locator('#settings-tab-data').click();
  // 同じファイルを先に検査しても、この後の復元で3件すべて新規追加される。
  const inspect = page.locator('.backup-inspection');
  await inspect.locator('summary').click();
  const sample = {
    name: html ? 'walk.HTML' : 'walk.jsonl',
    mimeType: html ? 'text/html' : 'application/x-ndjson',
    buffer,
  };
  await inspect.locator('input').setInputFiles({ ...sample, buffer: buffer.subarray(0, 64) });
  await inspect.locator('[data-result=error]').waitFor();
  await inspect.locator('input').setInputFiles(sample);
  await inspect.locator('[data-result=ok]').waitFor();
  assert.match(await inspect.innerText(), /カード3件、記事本文1件/);
  page.once('dialog', (d) => d.accept());
  await page.locator('.upload-area input').setInputFiles({
    name: html ? 'walk.HTML' : 'walk.jsonl',
    mimeType: html ? 'text/html' : 'application/x-ndjson',
    buffer,
  });
  const status = page.locator('#transfer-import-status:is([data-state="done"], [data-state="error"])');
  await status.waitFor();
  assert.match(await status.textContent(), /追加 3件、本文復元 1件、スキップ 0件/);
}

async function exportHtml(page, url, picker) {
  await page.addInitScript((picker) => {
    // 選択できるファイルは、この使い捨てプロファイルに作るものだけ。
    window.showSaveFilePicker = picker
      ? async ({ suggestedName }) => {
          const dir = await navigator.storage.getDirectory();
          window.testFile = await dir.getFileHandle(suggestedName, { create: true });
          return window.testFile;
        }
      : undefined;
  }, picker);
  await restore(page, url, backup());
  await page.locator('#protection-count').filter({ hasText: '3件 / 全3件' }).waitFor();
  const zip = await download(page, page.locator('#export-markdown'));
  assert.match(zip.name, /^truefav-notes-\d{4}-\d{2}-\d{2}\.zip$/);
  assert.equal(zip.buffer.readUInt32LE(0), 0x04034b50);
  assert.ok(zip.buffer.includes('遠足/持ち物.md'));
  assert.ok(zip.buffer.includes('source: "https://example.org/article/0"'));
  assert.ok(zip.buffer.includes('![[attachments/'));
  assert.ok(!zip.buffer.includes(noteUrl));
  assert.match(await page.locator('#protection-count').textContent(), /3件 \/ 全3件/);
  assert.equal(await page.locator('#backup-shortcuts').isChecked(), false);
  await shortcutFixture(page, true);
  await page.locator('#backup-shortcuts').check();
  const button = page.getByRole('button', { name: 'オフライン閲覧用HTMLを保存', exact: true });
  await page.setViewportSize({ width: 320, height: 850 });
  await button.scrollIntoViewIfNeeded();
  assert.ok(await button.evaluate((el) => el.getBoundingClientRect().right <= innerWidth));
  if (picker) await page.screenshot({ path: 'test-results/offline-viewer/panel-mobile.png' });
  if (!picker) {
    const result = await download(page, button);
    await page
      .locator('.protection')
      .getByText(/ダウンロード開始/)
      .waitFor();
    assert.match(await page.locator('#protection-count').textContent(), /3件 \/ 全3件/);
    return result;
  }
  await button.click();
  await page.locator('#protection-count').filter({ hasText: '0件 / 全3件' }).waitFor();
  const status = page.locator('#transfer-export-status:is([data-state="done"], [data-state="error"])');
  await status.waitFor();
  assert.equal(await status.getAttribute('data-state'), 'done', await status.textContent());
  const { name, text } = await page.evaluate(async () => {
    const file = await window.testFile.getFile();
    return { name: file.name, text: await file.text() };
  });
  return { name, buffer: Buffer.from(text) };
}

async function checkViewer(path, name) {
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block', viewport: desktop });
  page.setDefaultTimeout(8000);
  const failures = [];
  page.on('pageerror', (e) => failures.push(e.message));
  const url = pathToFileURL(path).href;
  page.on('request', (r) => {
    if (r.url() !== url && !/^(blob|data):/.test(r.url())) failures.push(r.url());
  });
  await page.addInitScript(() => {
    window.violations = [];
    document.addEventListener('securitypolicyviolation', (e) => window.violations.push(e.blockedURI));
  });
  await page.goto(url);
  const results = page.locator('#results article:visible');
  const search = page.locator('#search');
  const tag = page.locator('#tag');
  async function matches(n) {
    await page.waitForFunction(
      (n) =>
        [...document.querySelectorAll('#results article')].filter((e) => e.getClientRects().length).length ===
        n,
      n,
    );
    assert.equal(await results.count(), n);
  }
  await matches(3);
  assert.match(await results.nth(0).textContent(), /📌.*木漏れ日/s);
  assert.match(await results.nth(1).textContent(), /📌.*水辺の地図/s);
  assert.equal(await tag.locator('option').nth(1).textContent(), '散歩');
  assert.equal(await page.locator('[data-not-markup],a[href*="notes.truefav.invalid"]').count(), 0);
  assert.deepEqual(
    (await results.locator('.note .markdown-body strong').allTextContents()).sort(),
    ['プレーンテキスト', '川辺'].sort(),
  );
  assert.equal(await results.locator('.markdown-body h2').textContent(), '水筒と帽子🍃');
  assert.equal(await results.nth(2).locator(':scope > h2').count(), 0);
  assert.doesNotMatch(await page.locator('#results').innerText(), /truefav-card:/);
  await results.getByRole('button', { name: 'メモ', exact: true }).click();
  assert.ok(await page.locator('article:focus').filter({ hasText: '水筒と帽子' }).count());
  assert.equal(await results.locator('.markdown-body img').count(), 1);
  assert.equal(
    await results.locator('.markdown-body img').getAttribute('src'),
    'data:image/webp;base64,' + noteImages.images[0].data,
  );
  const task = results.locator('.markdown-body input[type=checkbox]');
  assert.ok(await task.isChecked());
  assert.ok(await task.isDisabled());
  await page.screenshot({ path: 'test-results/offline-viewer/' + name + '.png' });
  await search.fill('川辺');
  await matches(1);
  await results.getByRole('button', { name: '持ち物を確認' }).click();
  await matches(3);
  assert.ok(await page.locator('article:focus').filter({ hasText: '水筒と帽子' }).count());
  await page.setViewportSize({ width: 320, height: 820 });
  await search.fill('木漏れ日');
  await matches(1);
  assert.match(await results.textContent(), /木漏れ日の写真/);
  assert.equal(await results.locator('.note .markdown-body strong').textContent(), 'プレーンテキスト');
  const walk = tag.locator('option').filter({ hasText: '散歩' });
  await tag.selectOption(await walk.evaluate((option) => option.value));
  await matches(0);
  await search.clear();
  await matches(2);
  await search.fill('水筒');
  await matches(1);
  assert.match(await results.textContent(), /水筒と帽子🍃/);
  assert.equal(await results.locator('img').count(), 1);
  await results.locator('.markdown-body img').click();
  await page.locator('#preview[open] img').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#preview').waitFor({ state: 'hidden' });
  await search.fill('青いベンチ');
  await results.filter({ hasText: '水辺の地図' }).waitFor();
  await matches(1);
  for (const summary of await results.locator('details > summary').all()) {
    if (await summary.evaluate((e) => !e.parentElement.open)) await summary.click();
  }
  assert.ok((await results.textContent()).includes(articleText));
  assert.equal(await page.locator('[data-not-markup]').count(), 0);
  const image = results.locator('img').first();
  await image.scrollIntoViewIfNeeded();
  assert.equal(
    await image.evaluate(async (img) => {
      await img.decode();
      return img.naturalWidth;
    }),
    8,
  );
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.screenshot({ path: 'test-results/offline-viewer/' + name + '-mobile.png', fullPage: true });
  await image.click();
  await page.locator('#preview[open] img').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#preview').waitFor({ state: 'hidden' });

  // 絞り込み中でも取り出したJSONLに全カードが残り、実際に復元できることを確認する。
  const file = await download(page, page.locator('#save-backup'));
  assert.match(file.name, /\.jsonl$/);
  const decoded = file.buffer
    .toString('utf8')
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.deepEqual(decoded.find((row) => row.article)?.article, article);
  assert.deepEqual(decoded[0].shortcuts.pinned, ['散歩']);
  assert.equal(decoded.find((row) => row.article).pin, 2);
  assert.deepEqual(decoded.find((row) => row.article)?.post.attachments, attached());
  const restored = decoded.find((row) => row.post?.url === noteUrl)?.post;
  assert.equal(restored.title, '');
  assert.equal(restored.memo, noteText);
  assert.equal(Object.hasOwn(restored, 'memoFormat'), false);
  assert.deepEqual(restored.attachments, noteImages);
  assert.deepEqual(await page.evaluate(() => window.violations), []);
  assert.deepEqual(failures, []);
  await page.close();
  const destination = await webPage();
  await restore(destination, origin + '/index.html', file.buffer);
  assert.equal((await shortcutFixture(destination)).searches[0].query.text, '小径');
  assert.match(
    await destination.locator('#transfer-import-status').textContent(),
    /検索条件1件、カードのピン留め2件、タグのピン留め1件/,
  );
  await destination.close();
}

async function check(page, url, name) {
  const html = await exportHtml(page, url, name === 'web');
  assert.match(html.name, /^truefav-\d{4}-\d{2}-\d{2}\.html$/);
  await page.close();
  // 閲覧スクリプトを書き換えられたファイルでも、取り込みではコードや画像を実行しない。
  const direct = await webPage();
  const probe = html.buffer
    .toString('utf8')
    .replace(
      '<script>',
      '<script>globalThis.ranViewer = true;</script><img src="https://example.invalid/probe"><script>',
    );
  const external = [];
  direct.on('request', (r) => {
    if (r.url().startsWith('https://example.invalid/')) external.push(r.url());
  });
  await restore(direct, origin + '/index.html', Buffer.from(probe), true);
  assert.ok(probe.includes('globalThis.ranViewer'));
  assert.equal(await direct.evaluate(() => globalThis.ranViewer), undefined);
  assert.deepEqual(external, []);
  assert.equal((await shortcutFixture(direct)).searches[0].query.text, '小径');
  assert.match(
    await direct.locator('#transfer-import-status').textContent(),
    /検索条件1件、カードのピン留め2件、タグのピン留め1件/,
  );
  await direct.close();
  const dir = await mkdtemp(join(tmpdir(), 'truefav-viewer-'));
  const path = join(dir, html.name);
  try {
    await writeFile(path, html.buffer);
    await checkViewer(path, name);
    // JSONはまだ読めるが、元の記録と異なる場合。部分的な検索や再出力で成功を装わない。
    const damaged = html.buffer.toString('utf8').replace('水辺の地図', '水辺の写真');
    assert.notEqual(damaged, html.buffer.toString('utf8'));
    await writeFile(path, damaged);
    const broken = await browser.newPage({ offline: true, serviceWorkers: 'block' });
    await broken.goto(pathToFileURL(path).href);
    await broken.locator('#problem').waitFor({ timeout: 5000 });
    assert.ok(await broken.locator('#save-backup').isDisabled());
    assert.equal(await broken.locator('#results article').count(), 0);
    await broken.close();
    console.log(
      'PASS',
      name,
      'offline HTML, search, tags, attachments, no external requests, JSONL restore, damaged data',
    );
  } finally {
    await unlink(path);
    await rmdir(dir);
  }
}

const browser = await chromium.launch({ executablePath: process.env.TRUEFAV_CHROME });
try {
  await check(await webPage(), origin + '/index.html', 'web');
  const context = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), desktop);
  try {
    await context.route(/^https?:/, (route) => route.abort());
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await check(await context.newPage(), new URL('index.html', worker.url()).href, 'extension');
  } finally {
    await context.close();
  }
} finally {
  await browser.close();
}
