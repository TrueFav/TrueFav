// 外部通信をすべて遮断。模擬MCPと隔離したブラウザ内のファイルだけで確認する。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const site = 'https://truefav.github.io';
const worker = 'https://truefav-mcp.truefav.workers.dev';
const artwork = 'https://www.pixiv.net/artworks/123456789';
const viewing = 'https://www.phixiv.net/artworks/123456789';
const path = 'img-master/img/2025/04/01/23/11/30/123456789_p0_master1200.jpg';
const source = 'https://i.pximg.net/c/250x250_80_webp/' + path;
const direct = 'https://www.phixiv.net/i/' + path;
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
  let settings = false;
  let images = false;
  let failPublish = false;
  const withPath = width >= 1000;
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === site && /^\/(?:assets\/|icons\/)?[\w.-]+$/.test(url.pathname))
      return route.fulfill({ path: resolve(root, url.pathname.slice(1)) });
    // 一覧の表紙用に既存のpixiv公式プレビューだけが要求される。phixiv宛てなら失敗。
    if (
      req.resourceType() === 'image' &&
      (url.href === source || url.href === 'https://embed.pixiv.net/artwork.php?illust_id=123456789')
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
    if (action === 'capabilities')
      return reply({
        phixiv: true,
        phixivPerWork: supported,
        // 接続元は現行サーバーと同様に記録し、phixiv関連の対応だけを段階的に変える。
        shareSource: true,
        settings,
        phixivImages: images,
        shareDays: [7, 30],
      });
    if (action === 'settings') return reply({ ok: true, shareDays: req.postDataJSON().shareDays });
    if (action === 'publish' && failPublish) return route.fulfill({ status: 503, headers, json: {} });
    if (action === 'suspend') return reply({ ok: true });
    if (action === 'pair') return reply({ token: 't'.repeat(43) });
    if (action === 'publish') uploads.push(req.postDataJSON());
    else if (action !== 'disconnect') errors.push(action);
    return reply({ ok: true, cleared: true });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  page.on('pageerror', (error) => errors.push(error.message));
  let cancel = false;
  const prompts = [];
  page.on('dialog', (dialog) => {
    prompts.push(dialog.message());
    return cancel ? dialog.dismiss() : dialog.accept();
  });
  await page.addInitScript(() => {
    window.showSaveFilePicker = async ({ suggestedName }) => {
      const dir = await navigator.storage.getDirectory();
      return dir.getFileHandle(window.secondExport ? 'second.jsonl' : suggestedName, { create: true });
    };
  });

  const local = page.locator('.mcp-export');
  const remote = page.locator('.mcp-remote');
  const cloudOption = remote.locator('#remote-phixiv');
  const cloudImages = remote.locator('#remote-phixiv-images');
  const edit = remote.locator('#remote-edit-settings');
  const apply = remote.locator('#remote-save-settings');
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
    for (const option of [cloudOption, cloudImages]) {
      if (withoutPlugin && root === withoutPlugin) assert.equal(await option.count(), 0);
      else assert.equal(await option.isChecked(), false);
    }
  };
  const fit = async (selector = '.settings-dialog') =>
    assert.ok(await page.locator(selector).evaluate((el) => el.scrollWidth <= el.clientWidth + 2));
  function checkCloud(permitted) {
    const {
      scope,
      items: [card],
    } = uploads.at(-1);
    assert.equal(card.url, artwork);
    assert.equal(scope.source, 'web');
    assert.equal(card.phixivAllowed, permitted ? true : undefined);
    assert.equal(card.phixivImagePath, permitted && withPath ? path : undefined);
    assert.equal(scope.phixiv, permitted ? true : undefined);
    assert.equal(scope.phixivImages, permitted ? true : undefined);
    assert.ok(!JSON.stringify(uploads).includes('artworkGrants'));
    assert.ok(!JSON.stringify(uploads).includes(viewing));
    assert.ok(!JSON.stringify(uploads).includes('pximg.net'));
  }
  async function checkLocal(permitted) {
    const data = await page.evaluate(async () => {
      const file = await (await navigator.storage.getDirectory()).getFileHandle('truefav-mcp.jsonl');
      return (await file.getFile()).text();
    });
    const [header, row] = data
      .split('\n')
      .slice(0, 2)
      .map((line) => JSON.parse(line));
    assert.equal(header.mcp.phixiv, false);
    assert.equal(header.mcp.phixivPerWork, true);
    assert.equal(row.post.url, artwork);
    assert.equal(row.phixivArtwork, permitted ? '123456789' : undefined);
    assert.equal(row.phixivImagePath, undefined);
    assert.ok(!data.includes(viewing));
  }
  const japanese = locale === 'ja-JP';
  try {
    const hash = new URLSearchParams({ share: artwork, title: 'テスト作品' });
    await page.goto(site + '/index.html' + (japanese ? '#' + hash : ''));
    if (japanese) {
      await page.locator('#bookmark-form input[name=tags]').fill('AI用');
      await press(page.locator('dialog[open]'), '保存する');
      await page.locator('.post-card').waitFor();
      if (withPath) {
        // PC幅では既存のプレビュー情報を持つカード、スマホ幅では作品URLだけのカード。
        await page.evaluate(
          (previewUrl) =>
            new Promise((resolve, reject) => {
              const request = indexedDB.open('truefav');
              request.onerror = () => reject(request.error);
              request.onsuccess = () => {
                const db = request.result;
                const tx = db.transaction('posts', 'readwrite');
                const store = tx.objectStore('posts');
                const first = store.openCursor();
                first.onsuccess = () => first.result.update({ ...first.result.value, pixiv: { previewUrl } });
                tx.oncomplete = () => resolve();
                tx.onabort = () => reject(tx.error);
                db.close();
              };
            }),
          source,
        );
        await page.reload();
        await page.locator('.post-card').waitFor();
      }
    } else await page.locator('.empty-state').waitFor();
    await open();
    await page.locator('#ai-setup-local').click();
    assert.equal(await localOption.isChecked(), false);
    await fit();
    await page.locator('#ai-setup-search').click();
    await next();
    const notices = {
      'ja-JP': ['外部サービス', 'AIの学習'],
      'en-US': ['external service', 'model training'],
      'ko-KR': ['외부 서비스', 'AI 학습'],
      'zh-CN': ['外部服务', '模型训练'],
      'zh-TW': ['外部服務', '模型訓練'],
    };
    for (const id of ['mcp-phixiv', 'remote-phixiv']) {
      const hint = page.locator('#' + id + '-hint');
      assert.match(await hint.innerText(), /phixiv/);
      for (const text of notices[locale]) assert.ok((await hint.innerText()).includes(text));
      assert.equal(await page.locator('#' + id).getAttribute('aria-describedby'), id + '-hint');
    }
    await fit();
    assert.deepEqual(calls, []);
    if (japanese) {
      // 起動時に一度だけ予約される自動更新を、手動の再送試験に重ねない。
      await page.waitForTimeout(1650);
      await cloudOption.check();
      assert.equal(await localOption.isChecked(), false);
      // 非対応のサーバーにはコードもカードも渡さず、設定画面からやり直せる。
      await press(remote, '共有を開始');
      await remote.getByText(/phixivへのリンクに対応/).waitFor();
      assert.deepEqual(calls, ['capabilities']);
      supported = true;
      await press(remote, '共有を開始');
      await remote.getByText(/画像閲覧用リンクはオン/).waitFor();
      checkCloud(false);
      await remote.getByText(/1枚目の画像URLは共有していません/).waitFor();
      // 旧サーバー、画像URL未対応サーバーのいずれにも画像情報を送らない。
      await edit.click();
      assert.equal(await apply.isDisabled(), true);
      assert.equal(await cloudImages.isChecked(), false);
      await cloudOption.uncheck();
      await cloudImages.check();
      assert.ok(await cloudOption.isChecked());
      await fit();
      const beforeChange = calls.length;
      await apply.click();
      await remote.getByText(/接続中の設定変更に対応していません/).waitFor();
      settings = true;
      await apply.click();
      await remote.getByText(/画像URLの共有に対応しているか確認できません/).waitFor();
      assert.deepEqual(calls.slice(beforeChange), ['capabilities', 'capabilities']);
      // 現在の接続で設定を変更。送信だけに失敗したら同じ接続のまま再試行する。
      images = true;
      failPublish = true;
      await remote.locator('#remote-days').selectOption('30');
      await apply.click();
      await remote.getByText(/新しい設定を端末に保存しました/).waitFor();
      assert.deepEqual(calls.slice(-4), ['capabilities', 'settings', 'publish', 'suspend']);
      failPublish = false;
      await press(remote, '今すぐ更新');
      await remote.locator('.mcp-invite-panel').waitFor();
      assert.deepEqual(calls.slice(-2), ['settings', 'publish']);
      assert.equal(calls.filter((value) => value === 'pair').length, 1);
      assert.equal(calls.includes('disconnect'), false);
      checkCloud(false);
      await edit.click();
      assert.equal(await remote.locator('#remote-days').inputValue(), '30');
      assert.ok(await cloudImages.isChecked());
      await remote.locator('#remote-cancel-settings').click();
      await edit.waitFor();
      assert.equal(await localOption.isChecked(), false);
      await localOption.check();
      await press(local, '新しいファイルを選んで開始');
      await local.getByText('自動更新を停止', { exact: true }).waitFor();
      assert.ok(await localOption.isChecked());
      assert.ok(await localOption.isDisabled());
      await checkLocal(false);
      await fit();
      await page.reload();
      await page.locator('.post-card').getByRole('button', { name: 'ブックマークを編集' }).click();
      const preview = page.locator('#bookmark-form .card-sharing');
      await preview.locator('summary').click();
      const cloud = preview.locator('[data-sharing-target=cloud]');
      const pc = preview.locator('[data-sharing-target=local]');
      const toggle = (section, permitted) =>
        section.locator(`.artwork-sharing-toggle[aria-pressed="${permitted}"]`);
      await toggle(pc, false).waitFor();
      await toggle(cloud, false).waitFor();
      assert.equal(await preview.getByText(viewing, { exact: true }).count(), 0);
      assert.equal(await preview.getByText(artwork, { exact: true }).count(), 2);
      // 確認を取り消しても、どちらの共有先にも変化がない。
      const beforeGrant = uploads.length;
      cancel = true;
      for (const [section, name] of [
        [cloud, 'クラウド'],
        [pc, 'PCのファイル'],
      ]) {
        await toggle(section, false).click();
        assert.match(prompts.at(-1), /AIの学習/);
        assert.ok(prompts.at(-1).includes(name));
        assert.ok(await toggle(section, false).isVisible());
      }
      cancel = false;
      assert.equal(uploads.length, beforeGrant);
      checkCloud(false);
      await checkLocal(false);
      // 作品の許可はクラウドとPCで独立。画像パスの有無はクラウドだけに適用。
      await toggle(cloud, false).click();
      await toggle(cloud, true).waitFor();
      await cloud.getByText(viewing, { exact: true }).waitFor();
      if (withPath) await cloud.getByText(direct, { exact: true }).waitFor();
      else await cloud.getByText(/1枚目の画像URLは含まれません/).waitFor();
      checkCloud(true);
      await checkLocal(false);
      await toggle(pc, false).click();
      await toggle(pc, true).waitFor();
      await pc.getByText(viewing, { exact: true }).waitFor();
      assert.equal(await pc.getByText(direct, { exact: true }).count(), 0);
      await checkLocal(true);
      assert.equal(await preview.locator('a, img').count(), 0);
      await fit('#bookmark-form .card-sharing');
      const beforeRevoke = prompts.length;
      await toggle(cloud, true).click();
      await toggle(cloud, false).waitFor();
      checkCloud(false);
      await checkLocal(true);
      await toggle(pc, true).click();
      await toggle(pc, false).waitFor();
      await checkLocal(false);
      assert.equal(prompts.length, beforeRevoke);
      assert.equal(await preview.getByText(viewing, { exact: true }).count(), 0);
      assert.equal(await preview.getByText(direct, { exact: true }).count(), 0);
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
        await local.getByRole('button', { name: 'PCの共有設定を変更', exact: true }).waitFor();
        await edit.waitFor();
        checkCloud(false);
      }
      await press(remote, '接続を解除');
      await next();
      const before = calls.length;
      await press(remote, '共有を開始');
      await remote.getByRole('button', { name: '接続を解除', exact: true }).waitFor();
      if (withoutPlugin) assert.equal(await remote.getByText(/画像閲覧用リンク/).count(), 0);
      else await remote.getByText(/画像閲覧用リンクはオフ/).waitFor();
      assert.deepEqual(calls.slice(before), ['capabilities', 'pair', 'publish']);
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
