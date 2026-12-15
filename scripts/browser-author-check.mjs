// テスト用の拡張に架空の投稿を追加し、名前とアイコンが別々にも引き継げるか確かめる。
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

const folder = resolve(process.env.TRUEFAV_BUILD || 'dist');
const profile = await mkdtemp(join(tmpdir(), 'truefav-author-'));
const context = await launchFixture(profile, folder, { width: 1120, height: 860 });
const issues = [];
context.on('page', (page) => page.on('pageerror', (error) => issues.push(error.message)));

try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const url = new URL('index.html', worker.url()).href;
  const page = await context.newPage();
  page.setDefaultTimeout(8500);
  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  const form = page.locator('#bookmark-form');
  const name = form.locator('[name=author]');
  const picker = form.locator('.tf-avatar-file');
  const preview = form.locator('.tf-author-preview img');
  const history = form.locator('.tf-history');
  const toggle = form.locator('.tf-history-toggle');
  const row = history.locator('.tf-history-row').filter({ hasText: '水辺の写真家' });
  const first = page.locator('.post-card').filter({ hasText: '湖畔の朝' });
  const second = page.locator('.post-card').filter({ hasText: '風の便り' });

  const add = async (address, title) => {
    await page.getByRole('button', { name: 'URLを追加' }).click();
    await form.locator('input[type=url]').fill(address);
    await form.getByLabel('タイトル').fill(title);
  };

  const save = async () => {
    await page.getByRole('button', { name: '保存する', exact: true }).click();
    await form.waitFor({ state: 'detached' });
  };

  // 縦長の画像を指定。中央の切り抜きと縮小が行われ、添付欄には入らない。
  await add('https://example.org/photo', '湖畔の朝');
  await name.fill('水辺の写真家');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 640;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#385875';
    ctx.fillRect(0, 0, 320, 640);
    ctx.fillStyle = '#e7aa70';
    ctx.beginPath();
    ctx.arc(160, 300, 95, 0, 2 * Math.PI);
    ctx.fill();
    ctx.fillStyle = '#80b5bb';
    ctx.fillRect(0, 348, 320, 170);
    return canvas.toDataURL().split(',')[1];
  });
  await picker.setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await preview.waitFor();
  const source = await preview.getAttribute('src');
  assert.match(source, /^data:image\/webp;base64,/);
  assert.equal(await form.locator('.tf-thumb').count(), 0);
  await save();
  await page.reload();
  const photo = first.locator('.avatar img');
  await photo.waitFor();
  assert.equal(await photo.getAttribute('src'), source);
  assert.deepEqual(await photo.evaluate((i) => [i.naturalWidth, i.naturalHeight]), [192, 192]);

  // 名前だけとアイコンだけを選んでも、もう一方は編集中の値を保つ。
  await add('https://x.com/other/status/1234567890123456789', '風の便り');
  await name.fill('最初の名前');
  await toggle.click();
  await history.locator('input').fill('存在しない候補');
  await history.getByText('該当する投稿者がいません。').waitFor();
  await history.locator('input').fill('水辺');
  await row.locator('.tf-history-icon').click();
  assert.equal(await name.inputValue(), '最初の名前');
  assert.equal(await preview.getAttribute('src'), source);
  await form.locator('.tf-avatar-reset').click();
  await toggle.click();
  await row.locator('.tf-history-name').click();
  assert.equal(await name.inputValue(), '水辺の写真家');
  assert.equal(await preview.count(), 0);
  await name.fill('');

  await toggle.click();
  await row.waitFor();
  await mkdir('test-results', { recursive: true });
  if (process.env.TRUEFAV_AUTHOR_SCREENSHOT) {
    await page.getByRole('dialog').screenshot({ path: 'test-results/author-history.png' });
  }
  await page.setViewportSize({ width: 320, height: 720 });
  assert.ok(await form.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await row.locator('.tf-history-pair').click();
  assert.equal(await name.inputValue(), '水辺の写真家');
  assert.equal(await preview.getAttribute('src'), source);
  await save();
  await page.setViewportSize({ width: 1120, height: 860 });
  await page.reload();
  await second.locator('.avatar img').waitFor();
  assert.equal(await second.locator('.avatar img').getAttribute('src'), source);
  assert.equal(await second.locator('.author-name').textContent(), '水辺の写真家');

  // 壊れた画像では元の内容を維持する。取り消しと手動解除はこのカードだけに反映する。
  const edit = second.getByRole('button', { name: 'ブックマークを編集' });
  await edit.click();
  await picker.setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('bad') });
  await form.getByText(/読み込める画像ファイル/).waitFor();
  assert.equal(await preview.getAttribute('src'), source);
  await form.locator('.tf-avatar-reset').click();
  await page.getByRole('button', { name: 'キャンセル' }).click();
  await edit.click();
  assert.equal(await preview.getAttribute('src'), source);
  await form.locator('.tf-avatar-reset').click();
  await save();
  await page.reload();
  await photo.waitFor();
  await second.waitFor();
  assert.equal(await second.locator('.avatar img').count(), 0);
  assert.equal(await second.locator('.author-name').textContent(), '水辺の写真家');
  assert.equal(await photo.getAttribute('src'), source);
  assert.deepEqual(issues, []);
  console.log(
    'PASS: manual icon, persistence, history search, per-field and pair selection, 320px, cancel and reset.',
  );
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
