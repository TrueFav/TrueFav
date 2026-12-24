// Exercise the built library, including IndexedDB handle persistence, file
// writes and revocation. The test uses the isolated origin's private filesystem.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const browser = await chromium.launch({ headless: true, executablePath: process.env.TRUEFAV_CHROME });
const dir = mkdtempSync(join(tmpdir(), 'truefav-browser-mcp-'));
const file = join(dir, 'truefav-mcp.jsonl');
const origin = 'https://truefav.example';
const errors = [];
try {
  const context = await browser.newContext({
    locale: 'ja-JP',
    serviceWorkers: 'block',
    viewport: { width: 390, height: 810 },
  });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || !/^\/(?:assets\/|icons\/)?[\w.-]+$/.test(url.pathname)) return route.abort();
    return route.fulfill({ path: resolve('web-dist', url.pathname.slice(1)) });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    if (sessionStorage.getItem('manualOnly')) {
      window.showSaveFilePicker = undefined;
      return;
    }
    window.showSaveFilePicker = async ({ suggestedName }) => {
      const dir = await navigator.storage.getDirectory();
      return dir.getFileHandle(sessionStorage.getItem('testFile') || suggestedName, { create: true });
    };
  });
  const panel = page.locator('.mcp-export');
  const openAi = async () => {
    await page.locator('.post-card').first().waitFor();
    if (!(await page.locator('.settings-button').isVisible()))
      await page.locator('.breadcrumbs button').first().click();
    await page.locator('.settings-button').click();
    await page.locator('#settings-tab-ai').click();
  };
  const open = async () => {
    await openAi();
    await panel.locator('#mcp-tag').waitFor({ state: 'attached' });
    if (!(await panel.locator('#mcp-tag').isVisible())) await page.locator('#ai-setup-local').click();
    await panel.locator('#mcp-tag').waitFor();
  };
  const verify = async (count, name = 'truefav-mcp.jsonl') => {
    let text;
    for (let attempt = 0; attempt < 60; attempt++) {
      text = await page.evaluate(async (filename) => {
        const handle = await (await navigator.storage.getDirectory()).getFileHandle(filename);
        return (await handle.getFile()).text();
      }, name);
      if (text && JSON.parse(text.trim().split('\n').at(-1)).count === count) break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    assert.equal(JSON.parse(text.trim().split('\n').at(-1)).count, count);
    assert.doesNotMatch(text, /非共有メモ/);
    writeFileSync(file, text);
    const result = execFileSync(
      process.execPath,
      ['mcp/server.mjs', '--file', file, '--follow', '--query', '旅行'],
      { encoding: 'utf8', windowsHide: true },
    );
    assert.equal(JSON.parse(result).total, count);
  };
  const card = page.locator('.post-card');
  const tag = async (add, target = card) => {
    await target.locator('.add-tag').click();
    if (add) await page.getByLabel('追加するタグ名').fill('AI用');
    else await page.locator('.editable-tag').getByText('AI用').click();
    await page.getByRole('dialog').getByRole('button', { name: '保存する', exact: true }).click();
    await page.locator('dialog[open]').waitFor({ state: 'detached' });
  };
  await page.goto(
    origin +
      '/index.html#' +
      new URLSearchParams({ share: 'https://bookmark.example/trip', title: '旅行の資料' }),
  );
  await page.locator('#bookmark-form [name=memo]').fill('非共有メモ');
  await page.getByRole('dialog').getByRole('button', { name: '保存する', exact: true }).click();
  await card.waitFor();
  await open();
  assert.equal(await panel.locator('input:checked').count(), 0);
  assert.equal(await panel.locator('#mcp-tag').inputValue(), 'AI用');
  await panel.getByText('新しいファイルを選んで開始').click();
  await panel.getByRole('button', { name: '自動更新を停止', exact: true }).waitFor();
  await verify(0);

  // 通常のバックアップは非共有メモも含む。保存先を取り違えても共有先を上書きしない。
  await page.locator('#settings-tab-data').click();
  assert.equal(await panel.count(), 0);
  const backup = page.getByRole('button', { name: '本文を含めてバックアップ', exact: true });
  await page.evaluate(() => sessionStorage.setItem('testFile', 'truefav-mcp.jsonl'));
  await backup.click();
  await page.locator('.import-result').filter({ hasText: 'MCP用ファイルへの上書きを防ぐため' }).waitFor();
  await verify(0);

  await page.evaluate(() => sessionStorage.setItem('testFile', 'private.jsonl'));
  await backup.click();
  await page
    .locator('.import-result')
    .filter({ hasText: 'カード1件、記事本文0件を書き出しました。' })
    .waitFor();
  const privateCopy = await page.evaluate(async () => {
    const dir = await navigator.storage.getDirectory();
    const target = await dir.getFileHandle('private.jsonl');
    return (await target.getFile()).text();
  });
  assert.match(privateCopy, /非共有メモ/);
  await verify(0);
  console.log('PASS: manual backup cannot overwrite the MCP file and succeeds at a separate destination.');

  await page.keyboard.press('Escape');
  await tag(true);
  await verify(1);
  await page.reload();
  await tag(false);
  await verify(0);
  await tag(true);
  await verify(1);
  // 自動更新中に共有タグを付けた新規カードは、保存を確定してから検索できる。
  await page.getByRole('button', { name: 'URLを追加', exact: true }).click();
  const form = page.locator('#bookmark-form');
  await form.locator('input[type=url]').fill('https://bookmark.example/lake');
  await form.getByLabel('タイトル', { exact: true }).fill('旅行の候補地');
  await form.locator('.draft-tags .tag-pill').filter({ hasText: 'AI用' }).click();
  await form.locator('[name=memo]').fill('非共有メモ');
  await verify(1);
  await page.getByRole('dialog').getByRole('button', { name: '保存する', exact: true }).click();
  const lake = card.filter({ hasText: '旅行の候補地' });
  await lake.waitFor();
  await verify(2);
  await tag(false, lake);
  await verify(1);
  console.log('PASS: a tag chosen at save controls MCP inclusion, private notes stay out.');
  await open();
  assert.equal(await panel.locator('#mcp-tag').isDisabled(), true);
  const edit = panel.getByRole('button', { name: 'PCの共有設定を変更', exact: true });
  const direct = panel.locator('#mcp-phixiv-images');
  await edit.click();
  await direct.check();
  assert.equal(await panel.locator('#mcp-phixiv').isChecked(), true);
  await panel.getByRole('button', { name: 'キャンセル', exact: true }).click();
  await panel.locator('#mcp-phixiv-images:disabled').waitFor();
  assert.equal(await direct.isChecked(), false);
  await edit.click();
  await direct.check();
  await panel.getByRole('button', { name: '同じファイルで共有を更新', exact: true }).click();
  await panel.locator('#mcp-phixiv-images:checked:disabled').waitFor();
  assert.equal(await panel.locator('#mcp-tag').inputValue(), 'AI用');
  await verify(1);
  await panel.getByRole('button', { name: '自動更新を停止', exact: true }).click();
  await panel.getByText('自動更新を停止し、MCP用ファイルを空にしました。').waitFor();
  await verify(0);

  // テスト専用ファイルの初回保存直後に限り、再読み込みの失敗を再現する。
  await page.evaluate(() => {
    sessionStorage.setItem('testFile', 'unverified.jsonl');
    const getFile = FileSystemFileHandle.prototype.getFile;
    FileSystemFileHandle.prototype.getFile = async function () {
      const saved = await getFile.call(this);
      if (saved.name === 'unverified.jsonl' && saved.size)
        throw new DOMException('Readback unavailable', 'NotAllowedError');
      return saved;
    };
  });
  await panel.getByText('新しいファイルを選んで開始').click();
  const warning = panel.getByText('「unverified.jsonl」への書き出しを確認できませんでした。', {
    exact: false,
  });
  await warning.waitFor();
  await page.reload();
  await openAi();
  await warning.waitFor();
  assert.equal(await panel.locator('#mcp-tag').count(), 0);
  await verify(1, 'unverified.jsonl');
  await panel.getByText('ファイルを確認したので設定を解除').click();
  await panel.getByText('新しいファイルを選んで開始').waitFor();
  await verify(1, 'unverified.jsonl');

  // 自動更新に対応しない環境では、通常のバックアップの共有範囲を案内する。
  await page.evaluate(() => sessionStorage.setItem('manualOnly', '1'));
  await page.reload();
  await openAi();
  assert.equal(await page.locator('#ai-setup-local').count(), 0);
  const manualWarning = panel.getByText(/非共有のメモや添付画像.*--tag.*--site.*--check/);
  await manualWarning.waitFor({ state: 'attached' });
  await panel.locator('summary').click();
  await manualWarning.waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS: MCP scope, CLI search, stop, first export recovery and manual backup warning.');
} finally {
  await browser.close();
  try {
    unlinkSync(file);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  rmdirSync(dir);
}
