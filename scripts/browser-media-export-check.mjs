// 一覧には画像の概要だけを残す。編集と書き出しでは実際の画像が必要になる。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import Papa from 'papaparse';
import { chromium } from 'playwright';
import { attached } from '../tests/image-fixture.ts';

const origin = 'https://media.example';
const current = resolve('web-dist');
const previous = process.argv[2] && resolve(process.argv[2]);
let build = previous || current;
const url = 'https://article.example/colors';
const original = {
  id: 'web-' + createHash('sha256').update(url).digest('hex'),
  kind: 'bookmark',
  url,
  title: '色見本',
  text: '元の概要',
  memo: '元のメモ',
  tags: [],
  savedAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  attachments: attached(),
};

const browser = await chromium.launch({ headless: true, executablePath: process.env.TRUEFAV_CHROME });
try {
  const context = await browser.newContext({ locale: 'ja-JP', serviceWorkers: 'block' });
  await context.route('**/*', (route) => {
    const target = new URL(route.request().url());
    if (target.origin !== origin || !/^\/(?:assets\/|icons\/)?[\w.-]+$/.test(target.pathname))
      return route.abort();
    return route.fulfill({ path: resolve(build, target.pathname.slice(1)) });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const card = page.locator('.post-card');

  async function openData() {
    await page.locator('.settings-button').click();
    await page.locator('#settings-tab-data').click();
  }

  async function download(format) {
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: format + 'で書き出す', exact: true }).click(),
    ]);
    return readFile(await file.path(), 'utf8');
  }

  // 表紙は2枚目で、AIに共有できるのも2枚目だけ。未共有の1枚目も両形式に含める。
  async function verifyExports(text, memo) {
    await openData();
    await page.getByText('添付画像 2枚（JSONL内で約1 KiB）', { exact: true }).waitFor();
    const { posts } = JSON.parse(await download('JSON'));
    assert.equal(posts.length, 1);
    assert.equal(posts[0].id, original.id);
    assert.equal(posts[0].text, text);
    assert.equal(posts[0].memo, memo);
    assert.deepEqual(posts[0].attachments, original.attachments);

    const csv = Papa.parse(await download('CSV'), { header: true, skipEmptyLines: true });
    assert.deepEqual(csv.errors, []);
    assert.equal(csv.data.length, 1);
    const row = csv.data[0];
    assert.equal(row.bookmark_id, original.id);
    assert.equal(row.text, text);
    assert.equal(JSON.parse(row.memo_json), memo);
    assert.deepEqual(JSON.parse(row.attachments_json), original.attachments);
    await page.keyboard.press('Escape');
  }

  await page.goto(origin + '/index.html');
  await page.locator('.empty-state').waitFor();
  await openData();
  await page.locator('.upload-area input').setInputFiles({
    name: 'colors.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ app: 'TrueFav', version: 1, posts: [original] })),
  });
  await page.locator('.import-result').filter({ hasText: '1件を取り込みました' }).waitFor();
  // 旧版を指定した場合は、同じブラウザの保存領域で新しい画面に切り替える。
  build = current;
  await page.reload();
  await card.waitFor();
  await verifyExports(original.text, original.memo);

  // 編集画面が画像を取り直した後、画像には触れずに概要だけを編集する。
  await card.getByRole('button', { name: 'ブックマークを編集' }).click();
  const rows = page.locator('dialog .tf-row');
  await rows.nth(1).waitFor();
  assert.equal(await rows.count(), 2);
  for (const [i, image] of original.attachments.images.entries()) {
    const row = rows.nth(i);
    assert.equal(await row.locator('.tf-thumb').getAttribute('src'), 'data:image/webp;base64,' + image.data);
    assert.equal(await row.locator('.tf-cover').getAttribute('aria-pressed'), String(i === 1));
    assert.equal(await row.locator('.tf-share input').isChecked(), !!image.share);
  }
  const text = '編集後の概要';
  await page.locator('#bookmark-form [name=text]').fill(text);
  await page.getByRole('dialog').getByRole('button', { name: '保存する', exact: true }).click();
  await card.getByText(text).waitFor();

  const memo = 'メモを更新, 赤と青';
  await card.locator('.memo-edit').click();
  await card.locator('.memo-editor textarea').fill(memo);
  await card.locator('.memo-editor button[type=submit]').click();
  await card.getByText(memo).waitFor();
  await verifyExports(text, memo);
  await page.reload();
  await card.getByText(memo).waitFor();
  await verifyExports(text, memo);
  if (previous) {
    build = previous;
    await page.reload();
    await card.getByText(memo).waitFor();
    await verifyExports(text, memo);
    console.log('PASS: previous build → current build → previous build, shared test database.');
  }

  assert.deepEqual(errors, []);
  console.log(
    'PASS: both WebP images, cover and MCP consent in JSON and CSV before and after edits and reload.',
  );
} finally {
  await browser.close();
}
