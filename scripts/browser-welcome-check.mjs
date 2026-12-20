// 一時プロファイルで初回案内、ファイル取り込みへの移動、ゴミ箱からの復元を試す。
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

const desktop = { width: 1366, height: 900 };
const context = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), desktop);

try {
  await context.route(/^https?:/, (route) => route.abort());
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(new URL('index.html', worker.url()).href);
  const empty = page.locator('.empty-state');
  await empty.waitFor();
  const privacy = empty.locator('.empty-privacy');
  assert.equal(await privacy.locator('h3').innerText(), 'あなたのお気に入りを、私たちは預かりません。');
  assert.match(
    await privacy.innerText(),
    /内容や検索語を開発者に送らず、TrueFavの公式サーバーにも保存しません/,
  );
  assert.match(await privacy.innerText(), /共有内容を一時的に処理.*認証情報・有効期限・照合情報/);
  assert.equal(await page.locator('.guide-link').count(), 0, '拡張にWeb版専用のリンクを表示しない');
  await mkdir('test-results', { recursive: true });
  await empty.getByRole('button', { name: '保存先と同期', exact: true }).click();
  await page.locator('dialog [role=tab][aria-selected=true]').filter({ hasText: '保存先と同期' }).waitFor();
  await page.locator('#settings-tab-general').click();
  await page.locator('.policy-links').waitFor();
  assert.match(
    await page.locator('dialog').innerText(),
    /カードやメモの内容はサーバーに保存せず、接続に必要な認証情報/,
  );
  assert.equal(await page.locator('.policy-links a[href$="#support"]').count(), 0);
  await page.keyboard.press('Escape');
  await page.locator('dialog').waitFor({ state: 'detached' });

  for (const width of [desktop.width, 390, 320]) {
    await page.setViewportSize({ width, height: desktop.height });
    if (width <= 600)
      await page.waitForFunction(() => document.querySelector('.sidebar').getBoundingClientRect().right <= 1);
    const overflow = await empty.evaluate(async (panel) => {
      await document.fonts.ready;
      return [
        document.documentElement,
        panel,
        ...panel.querySelectorAll('button, a, .empty-privacy, .empty-privacy *'),
      ].some((node) => node.scrollWidth > node.clientWidth + 1);
    });
    assert.equal(overflow, false, width + 'pxで初回案内が画面からはみ出しています。');
    await privacy.scrollIntoViewIfNeeded();
    await page.screenshot({ path: 'test-results/welcome-' + width + '.png', animations: 'disabled' });
  }

  // 確認中にファイル選択ダイアログが勝手に開かないことも確かめる。
  let pickerOpened = false;
  page.on('filechooser', () => {
    pickerOpened = true;
  });
  await empty.getByRole('button', { name: 'バックアップを取り込む' }).click();
  await page.locator('dialog .upload-area:focus-within').waitFor();
  assert.equal(pickerOpened, false);
  await page.keyboard.press('Escape');
  await page.locator('dialog').waitFor({ state: 'detached' });

  await page.setViewportSize(desktop);
  await empty.locator('.demo-link').click();
  await page.locator('.post-card').nth(23).waitFor();
  await page.locator('.breadcrumbs .demo-link').click();
  await empty.waitFor();
  assert.equal(await page.locator('.post-card').count(), 0);

  await empty.getByRole('button', { name: 'URLを貼り付ける' }).click();
  const url = page.locator('#bookmark-form input[type=url]:focus');
  await url.fill('https://library.example/first');
  const title = '最初の記事';
  await page.locator('#bookmark-form').getByLabel('タイトル', { exact: true }).fill(title);
  await page.getByRole('button', { name: '保存する', exact: true }).click();
  const card = page.locator('.post-card').filter({ hasText: title });
  await card.getByRole('button', { name: 'このブックマークを削除' }).click();
  await page.locator('dialog .button.danger').click();
  await empty.getByRole('button', { name: 'ゴミ箱を開く' }).click();
  await page.locator('.trash-row').getByRole('button', { name: '復元', exact: true }).click();
  await card.waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS: first visit at 320/390/1366px, backup focus, demo, first save, trash and restore.');
} finally {
  await context.close();
}
