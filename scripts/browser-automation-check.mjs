// 標準版と自動処理を外した版を、同じ試験用サイトで交互に開く。
// IndexedDBとMCPファイルは、このブラウザーの一時プロファイルだけに置く。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

if (!process.argv[2]) throw new Error('自動処理を外した試験版のフォルダーを指定してください。');
const standard = resolve('dist');
const reduced = resolve(process.argv[2]);
const origin = 'https://truefav.example';
const url = origin + '/index.html';
const title = '試験用の散歩地図';
const memo = '共有しないメモ';

const browser = await chromium.launch({ headless: true, executablePath: process.env.TRUEFAV_CHROME });
try {
  const context = await browser.newContext({
    locale: 'ja-JP',
    serviceWorkers: 'block',
    viewport: { width: 1280, height: 850 },
  });

  // ビルドの切り替えでは配信するファイルのみ変更する。外部サイトへの通信はすべて止める。
  let build = standard;
  await context.route('**/*', (route) => {
    const { origin: host, pathname } = new URL(route.request().url());
    if (host !== origin || !/^\/(?:assets\/|icons\/)?[\w.-]+$/.test(pathname)) return route.abort();
    return route.fulfill({ path: resolve(build, pathname.slice(1)) });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.showSaveFilePicker = async ({ suggestedName }) => {
      const directory = await navigator.storage.getDirectory();
      return directory.getFileHandle(suggestedName, { create: true });
    };
  });

  const card = page.locator('.post-card');
  const modal = page.getByRole('dialog');
  const save = modal.getByRole('button', { name: '保存する', exact: true });
  const backups = modal.locator('#automatic-backups');
  const history = modal.locator('.recovery-point');
  const aiTab = modal.locator('#settings-tab-ai');
  const dataTab = modal.locator('#settings-tab-data');
  const mcp = modal.locator('.mcp-export');
  const paused = mcp.getByText(/MCPの更新は休止中/);
  const stop = mcp.getByRole('button', { name: '自動更新を停止', exact: true });

  async function openSettings(tab) {
    await page.locator('.settings-button').click();
    await tab.click();
  }

  async function readSharedFile() {
    return page.evaluate(async () => {
      const directory = await navigator.storage.getDirectory();
      const handle = await directory.getFileHandle('truefav-mcp.jsonl');
      return (await handle.getFile()).text();
    });
  }

  async function switchTo(directory, tab) {
    build = directory;
    await page.reload();
    await page.locator('.post-card,.empty-state').first().waitFor();
    await openSettings(tab);
  }

  // 標準版でカード1件の履歴と共有ファイルを作る。MCPにはマイタグを付けたカードだけを渡す。
  await page.goto(url + '#' + new URLSearchParams({ share: 'https://guide.example/map', title }));
  await modal.locator('[name=memo]').fill(memo);
  await save.click();
  await card.locator('.add-tag').click();
  await modal.getByLabel('追加するタグ名').fill('AI用');
  await save.click();
  await modal.waitFor({ state: 'hidden' });
  await openSettings(dataTab);
  await backups.check();
  await history.waitFor();
  await aiTab.click();
  await mcp.locator('#mcp-tag').waitFor({ state: 'attached' });
  await mcp.locator('summary').click();
  await mcp.getByText('新しいファイルを選んで開始').click();
  await stop.waitFor();
  const shared = await readSharedFile();
  assert.ok(shared.includes(title));
  assert.ok(!shared.includes(memo));

  // 作成機能がない版でも、履歴を残したまま自動保存を解除できる。
  await switchTo(reduced, aiTab);
  await paused.waitFor();
  assert.equal(await modal.locator('.ai-setup').count(), 0);
  assert.equal(await mcp.locator('#mcp-tag').count(), 0);
  assert.equal(await readSharedFile(), shared);
  await dataTab.click();
  const disable = modal.getByRole('button', { name: '自動バックアップを停止', exact: true });
  await disable.click();
  await disable.waitFor({ state: 'detached' });
  assert.equal(await backups.count(), 0);
  await history.waitFor();

  // 復元で実際に1件戻ることを確かめる。試験用カードだけを取り除き、履歴とMCP設定は残す。
  await page.evaluate(async () => {
    if (location.origin !== 'https://truefav.example') throw Error('試験用サイトに限ります。');
    const database = await new Promise((done, fail) => {
      const request = indexedDB.open('truefav');
      request.onsuccess = () => done(request.result);
      request.onerror = () => fail(request.error);
    });
    try {
      await new Promise((done, fail) => {
        const tx = database.transaction(['posts', 'pending'], 'readwrite');
        const posts = tx.objectStore('posts');
        const rows = posts.getAll();
        rows.onsuccess = () => {
          const [item] = rows.result;
          if (rows.result.length !== 1 || item.url !== 'https://guide.example/map') return tx.abort();
          posts.delete(item.id);
          tx.objectStore('pending').delete(item.id);
        };
        tx.oncomplete = done;
        tx.onabort = () => fail(Error('試験用カードを確認できません。'));
      });
    } finally {
      database.close();
    }
  });
  await switchTo(reduced, dataTab);
  assert.equal(await card.count(), 0);
  page.once('dialog', (dialog) => dialog.accept());
  await history.getByRole('button', { name: '復元', exact: true }).click();
  await card.getByText(memo).waitFor();
  await page.keyboard.press('Escape');
  await modal.waitFor({ state: 'hidden' });

  // 休止中に共有対象のタイトルを変更しても、標準版へ戻っただけで共有が再開してはいけない。
  const privateTitle = '休止後の散歩地図';
  await card.getByRole('button', { name: 'ブックマークを編集' }).click();
  await modal.getByLabel('タイトル', { exact: true }).fill(privateTitle);
  await save.click();
  await card.getByText(privateTitle).waitFor();
  await switchTo(standard, dataTab);
  await history.waitFor();
  assert.equal(await backups.isChecked(), false);
  await aiTab.click();
  await paused.waitFor();
  assert.equal(await mcp.getByText('今すぐ更新').count(), 0);
  // 一覧を開いてから1.5秒後の更新と、その書き込みロックの解放まで待つ。
  await page.waitForTimeout(2000);
  await page.evaluate(() => navigator.locks.request('truefav-mcp-export', () => {}));
  assert.equal(await readSharedFile(), shared);
  await paused.waitFor();

  // 休止と停止を区別し、停止操作で初めてファイルの共有内容が空になることを確かめる。
  await switchTo(reduced, aiTab);
  await paused.waitFor();
  await stop.click();
  await mcp.getByText('自動更新を停止し、MCP用ファイルを空にしました。').waitFor();
  const empty = await readSharedFile();
  const rows = empty
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.equal(rows.length, 2);
  assert.equal(rows[1].count, 0);
  await switchTo(standard, aiTab);
  await mcp.locator('#mcp-tag').waitFor({ state: 'attached' });
  assert.equal(await mcp.locator('#mcp-tag').isEnabled(), true);
  assert.equal(await stop.count(), 0);
  assert.equal(await readSharedFile(), empty);
  assert.deepEqual(errors, []);
  console.log('PASS: retained recovery history, restore, backup opt-out, MCP pause across builds and stop.');
} finally {
  await browser.close();
}
