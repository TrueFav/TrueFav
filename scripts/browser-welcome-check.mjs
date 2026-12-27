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
  // 用途の選択を終えた後の空の一覧。選択中とスキップは別の初回設定試験で確認する。
  await worker.evaluate(() => chrome.storage.local.remove('truefav-social-start'));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(new URL('index.html', worker.url()).href);
  const empty = page.locator('.empty-state');
  await empty.waitFor();
  const restore = empty.locator('.empty-restore');
  const help = empty.locator('.empty-help');
  assert.ok(await empty.locator('.first-url').isVisible());
  assert.ok(await empty.locator('.first-note').isVisible());
  assert.equal(await empty.locator('.empty-more[open]').count(), 0);
  assert.ok(await empty.locator('.empty-migrate').isHidden());
  assert.ok(await empty.locator('.demo-link').isHidden());
  await help.locator('summary').press('Enter');
  const privacy = empty.locator('.empty-privacy');
  await privacy.waitFor();
  assert.equal(await privacy.locator('h3').innerText(), 'あなたのお気に入りを、私たちは預かりません。');
  assert.match(
    await privacy.innerText(),
    /内容や検索語を開発者に送らず、TrueFavの公式サーバーにも保存しません/,
  );
  assert.match(await privacy.innerText(), /共有内容を一時的に処理.*認証情報・有効期限・照合情報/);
  assert.equal(await page.locator('.guide-link').count(), 0, '拡張にWeb版専用のリンクを表示しない');
  const phoneSetup = empty.locator('a.empty-phone-setup');
  assert.equal(await phoneSetup.getAttribute('href'), 'https://truefav.github.io/index.html#phone-setup');
  assert.equal(await phoneSetup.getAttribute('rel'), 'noopener noreferrer');
  assert.equal(await phoneSetup.getAttribute('target'), '_blank');
  await mkdir('test-results', { recursive: true });
  await restore.locator('summary').press('Space');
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

  const tips = empty.locator('.empty-chrome-tips');
  await page.setViewportSize({ width: 320, height: 800 });
  for (const [language, expected] of [
    ['en', 'Quick search settings'],
    ['ko', '빠른 검색 설정'],
    ['zh-CN', '快速搜索设置'],
    ['zh-TW', '快速搜尋設定'],
    ['ja', 'クイック検索の設定'],
  ]) {
    await page.evaluate((lang) => localStorage.setItem('truefav-language', lang), language);
    await page.reload();
    await help.locator('summary').click();
    await restore.locator('summary').click();
    await tips.getByRole('button', { name: expected, exact: true }).waitFor();
    await tips.locator('kbd').waitFor();
    assert.equal(await tips.locator('button').count(), 2);
    assert.match(await tips.innerText(), /Tab.*Enter/);
    const clipped = await tips.evaluate(async (section) => {
      await document.fonts.ready;
      return [section, ...section.querySelectorAll('div, button, p, kbd')].some(
        (node) => node.scrollWidth > node.clientWidth + 1,
      );
    });
    assert.equal(clipped, false, language + ' 320px');
    assert.ok(await phoneSetup.isVisible());
    assert.equal(
      await empty
        .locator('.empty-transfer')
        .evaluate((section) =>
          [section, ...section.querySelectorAll('div, button, a, p')].some(
            (node) => node.scrollWidth > node.clientWidth + 1,
          ),
        ),
      false,
      language + ' phone setup 320px',
    );
    if (process.env.TRUEFAV_SOCIAL_START_SHOTS)
      await tips.screenshot({ path: 'test-results/welcome-chrome-' + language + '.png' });
  }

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
  await restore.locator('summary').click();
  assert.ok(await restore.getByRole('button', { name: 'バックアップを取り込む' }).isHidden());
  await restore.locator('summary').click();
  await restore.getByRole('button', { name: 'ほかのサービスから移行' }).click();
  await page.locator('dialog #migration-source:focus').waitFor();
  assert.equal(pickerOpened, false);
  await page.keyboard.press('Escape');
  await page.locator('dialog').waitFor({ state: 'detached' });
  if (await restore.locator('.empty-migrate').isHidden()) await restore.locator('summary').click();
  await restore.getByRole('button', { name: 'バックアップを取り込む' }).click();
  await page.locator('dialog .upload-area:focus-within').waitFor();
  assert.equal(pickerOpened, false);
  await page.keyboard.press('Escape');
  await page.locator('dialog').waitFor({ state: 'detached' });

  await page.setViewportSize(desktop);
  if (await empty.locator('.demo-link').isHidden()) await help.locator('summary').click();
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
  assert.equal(await tips.count(), 0);
  await page.locator('.trash-row').getByRole('button', { name: '復元', exact: true }).click();
  await card.waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASS: Chrome tips in five languages, 320/390/1366px, backup focus, demo, first save, trash and restore.',
  );
} finally {
  await context.close();
}
