// 外部通信をすべて遮断。模擬MCPと隔離したブラウザ内のファイルだけで確認する。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const site = 'https://truefav.github.io';
const worker = 'https://truefav-mcp.truefav.workers.dev';
const artwork = 'https://www.pixiv.net/artworks/123456789';
const viewing = 'https://www.phixiv.net/artworks/123456789';
const browser = await chromium.launch({ headless: true, executablePath: process.env.TRUEFAV_CHROME });

async function check(locale, width, withoutPlugin) {
  let root = process.env.TRUEFAV_WEB_BUILD || 'web-dist';
  const context = await browser.newContext({
    locale,
    serviceWorkers: 'block',
    viewport: { width, height: 850 },
  });
  const errors = [],
    calls = [],
    uploads = [];
  let supported = false;
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === site && /^\/(?:assets\/|icons\/)?[\w.-]+$/.test(url.pathname))
      return route.fulfill({ path: resolve(root, url.pathname.slice(1)) });
    // 一覧の表紙用に既存のpixiv公式プレビューだけが要求される。phixiv宛てなら失敗。
    if (
      req.resourceType() === 'image' &&
      url.href === 'https://embed.pixiv.net/artwork.php?illust_id=123456789'
    )
      return route.abort();
    if (url.origin !== worker || !url.pathname.startsWith('/publisher/')) {
      if (url.origin !== site) errors.push(url.origin);
      return route.abort();
    }
    const headers = {
      'Access-Control-Allow-Origin': site,
      'Access-Control-Allow-Headers': 'content-type, authorization',
      'Access-Control-Allow-Methods': 'POST',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const action = url.pathname.split('/').at(-1);
    calls.push(action);
    const reply = (json) => route.fulfill({ json, headers });
    if (action === 'capabilities') return reply(supported ? { phixiv: true } : {});
    if (action === 'pair') return reply({ token: 't'.repeat(43) });
    if (action === 'publish') uploads.push(req.postDataJSON());
    else if (action !== 'disconnect') errors.push(action);
    return reply({ ok: true, cleared: true });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('dialog', (dialog) => dialog.accept());
  await page.addInitScript(() => {
    window.showSaveFilePicker = async ({ suggestedName }) => {
      const dir = await navigator.storage.getDirectory();
      return dir.getFileHandle(window.secondExport ? 'second.jsonl' : suggestedName, { create: true });
    };
  });

  const local = page.locator('.mcp-export');
  const remote = page.locator('.mcp-remote');
  const cloudOption = remote.locator('#remote-phixiv');
  const localOption = local.locator('#mcp-phixiv');
  const press = (panel, name) => panel.getByRole('button', { name, exact: true }).click();
  const open = async () => {
    if (!(await page.locator('.settings-button').isVisible()))
      await page.locator('.breadcrumbs button').first().click();
    await page.locator('.settings-button').click();
    await page.locator('#settings-tab-ai').click();
  };
  const next = async () => {
    await remote.locator('#remote-dropbox').waitFor();
    await remote.locator('#remote-code').fill('a'.repeat(43));
    await remote.locator('#remote-next').click();
    await remote.locator('#remote-files').waitFor();
    if (withoutPlugin && root === withoutPlugin) assert.equal(await cloudOption.count(), 0);
    else assert.equal(await cloudOption.isChecked(), false);
  };
  const fit = async (selector = '.settings-dialog') =>
    assert.ok(await page.locator(selector).evaluate((el) => el.scrollWidth <= el.clientWidth + 2));
  const japanese = locale === 'ja-JP';
  try {
    const hash = new URLSearchParams({ share: artwork, title: 'テスト作品' });
    await page.goto(site + '/index.html' + (japanese ? '#' + hash : ''));
    if (japanese) {
      await page.locator('#bookmark-form input[name=tags]').fill('AI用');
      await press(page.locator('dialog[open]'), '保存する');
      await page.locator('.post-card').waitFor();
    } else await page.locator('.empty-state').waitFor();
    await open();
    await page.locator('#ai-setup-local').click();
    assert.equal(await localOption.isChecked(), false);
    await fit();
    await page.locator('#ai-setup-search').click();
    await next();
    const external = {
      'ja-JP': '外部サービス',
      'en-US': 'external service',
      'ko-KR': '외부 서비스',
      'zh-CN': '外部服务',
      'zh-TW': '外部服務',
    };
    for (const id of ['mcp-phixiv', 'remote-phixiv']) {
      const hint = page.locator('#' + id + '-hint');
      assert.match(await hint.innerText(), /phixiv/);
      assert.ok((await hint.innerText()).includes(external[locale]));
      assert.equal(await page.locator('#' + id).getAttribute('aria-describedby'), id + '-hint');
    }
    await fit();
    assert.deepEqual(calls, []);
    if (japanese) {
      await cloudOption.check();
      assert.equal(await localOption.isChecked(), false);
      // 非対応のサーバーにはコードもカードも渡さず、設定画面からやり直せる。
      await press(remote, '共有を開始');
      await remote.getByText(/phixivへのリンクに対応/).waitFor();
      assert.deepEqual(calls, ['capabilities']);
      supported = true;
      await press(remote, '共有を開始');
      await remote.getByText(/画像閲覧用リンクはオン/).waitFor();
      assert.equal(uploads.at(-1).scope.phixiv, true);
      assert.equal(uploads.at(-1).items[0].url, artwork);
      assert.ok(!JSON.stringify(uploads).includes(viewing));
      assert.equal(await localOption.isChecked(), false);
      await localOption.check();
      await press(local, '新しいファイルを選んで開始');
      await local.getByText('自動更新を停止', { exact: true }).waitFor();
      assert.ok(await localOption.isChecked());
      assert.ok(await localOption.isDisabled());
      const data = await page.evaluate(async () => {
        const file = await (await navigator.storage.getDirectory()).getFileHandle('truefav-mcp.jsonl');
        return (await file.getFile()).text();
      });
      assert.equal(JSON.parse(data.split('\n')[0]).mcp.phixiv, true);
      assert.ok(data.includes(artwork));
      assert.ok(!data.includes(viewing));
      await fit();
      await page.reload();
      await page.locator('.post-card').getByRole('button', { name: 'ブックマークを編集' }).click();
      const preview = page.locator('#bookmark-form .card-sharing');
      await preview.locator('summary').click();
      await preview.getByText(viewing, { exact: true }).nth(1).waitFor();
      assert.equal(await preview.getByText(artwork, { exact: true }).count(), 2);
      assert.equal(await preview.locator('a, img').count(), 0);
      await fit('#bookmark-form .card-sharing');
      await page.keyboard.press('Escape');
      // 同じ端末データのままプラグインを含まない構成でも確認する。
      if (withoutPlugin) {
        root = withoutPlugin;
        await page.reload();
        await page.locator('.post-card').waitFor();
      }
      await open();
      await remote.locator('summary').click();
      await remote.getByText(/画像閲覧用リンクはオン/).waitFor();
      if (withoutPlugin) {
        await local.getByText(/画像閲覧用リンクはオン/).waitFor();
        assert.equal(await localOption.count(), 0);
        assert.equal(await cloudOption.count(), 0);
        await local.getByText(/いったん自動更新を止め/).waitFor();
        await remote.getByText(/接続を解除し、再接続時/).waitFor();
        assert.equal(uploads.at(-1).scope.phixiv, true);
      }
      await press(remote, '接続を解除');
      await next();
      const before = calls.length;
      await press(remote, '共有を開始');
      await remote.getByRole('button', { name: '接続を解除', exact: true }).waitFor();
      if (withoutPlugin) assert.equal(await remote.getByText(/画像閲覧用リンク/).count(), 0);
      else await remote.getByText(/画像閲覧用リンクはオフ/).waitFor();
      assert.deepEqual(calls.slice(before), ['pair', 'publish']);
      assert.ok(!Object.hasOwn(uploads.at(-1).scope, 'phixiv'));
      assert.equal(uploads.at(-1).items[0].url, artwork);
      if (!withoutPlugin) assert.ok(await localOption.isChecked());
      await press(local, '自動更新を停止');
      await local.getByRole('button', { name: '新しいファイルを選んで開始', exact: true }).waitFor();
      if (withoutPlugin) assert.equal(await localOption.count(), 0);
      else assert.equal(await localOption.isChecked(), false);
      await page.evaluate(() => {
        window.secondExport = true;
      });
      await press(local, '新しいファイルを選んで開始');
      await local.getByText('自動更新を停止', { exact: true }).waitFor();
      const second = await page.evaluate(async () => {
        const file = await (await navigator.storage.getDirectory()).getFileHandle('second.jsonl');
        return (await file.getFile()).text();
      });
      assert.equal(JSON.parse(second.split('\n')[0]).mcp.phixiv, false);
      assert.ok(second.includes(artwork));
      assert.ok(!second.includes(viewing));
    }
    assert.deepEqual(errors, []);
    console.log(locale, width, withoutPlugin ? 'without plugin after reload' : 'plugin', 'OK');
  } catch (error) {
    console.error(locale, width, errors, calls);
    throw error;
  } finally {
    await context.close();
  }
}

try {
  await check('ja-JP', 1200);
  for (const locale of ['ja-JP', 'en-US', 'ko-KR', 'zh-CN', 'zh-TW']) await check(locale, 375);
  if (process.env.TRUEFAV_NO_PHIXIV_BUILD) await check('ja-JP', 390, process.env.TRUEFAV_NO_PHIXIV_BUILD);
} finally {
  await browser.close();
}
