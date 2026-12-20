import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

// 空のプロファイルと架空のページだけで、診断用メッセージが実際のタブに届くことを確認する。
const context = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), {
  width: 1280,
  height: 900,
});
try {
  context.setDefaultTimeout(45000);
  const errors = [];
  context.on('weberror', (error) => errors.push(error.error().message));
  await context.setOffline(true);
  const home = 'https://x.com/home';
  await context.route(/^https?:/, (route) =>
    route.request().url() === home
      ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><body>Fixture</body>' })
      : route.abort(),
  );
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const app = await context.newPage();
  await app.goto(new URL('index.html', worker.url()).href);
  await app.locator('.settings-button').click();
  await app.getByRole('button', { name: 'SNSの連携を設定する', exact: true }).click();
  const first = app.locator('.social-site').first();
  const check = app.getByRole('button', { name: '状態を再確認', exact: true });
  const status = async (name) => {
    try {
      await first.locator('.social-site-status[data-status="' + name + '"]').waitFor();
    } catch (error) {
      console.log(
        'Expected',
        name,
        'observed',
        await first.locator('.social-site-status').textContent(),
        errors,
      );
      throw error;
    }
  };
  await status('xUnverified');
  await app.locator('.social-site-status[data-status=off]').first().waitFor();
  // 常時注入される X では Chrome の権限上、URL 検索の結果が空になる。模擬するのは
  // このタブの検索結果だけで、メッセージ送受信と設定反映は実際の拡張を経由する。
  const [x, id] = await Promise.all([
    context.waitForEvent('page'),
    app.evaluate(async () => (await chrome.tabs.create({ url: 'about:blank' })).id),
  ]);
  await x.goto(home);
  const ready = await app.evaluate(async (id) => {
    for (let i = 0; i < 50; i++) {
      const result = await chrome.tabs
        .sendMessage(id, { type: 'CHECK_SOCIAL_CONNECTION' }, { frameId: 0 })
        .catch(() => undefined);
      if (result?.network === 'x' && result.actions.includes('like')) return true;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return false;
  }, id);
  assert.ok(ready, 'isolated X fixture responds to the extension');
  await app.bringToFront();
  // タブのURLがChromeから見えない場合も、X自身からの応答で設定を照合できる。
  await check.click();
  await status('xResponded');
  assert.deepEqual(await app.evaluate(() => chrome.storage.local.get('truefav-x-check')), {});
  assert.equal(await app.locator('.post-card').count(), 0);
  await app.evaluate(
    ([id, url]) => {
      const api = window.browser?.runtime?.id ? window.browser : chrome;
      const query = api.tabs.query.bind(api.tabs);
      api.tabs.query = async (filter) =>
        filter.url?.includes('https://x.com/*') ? [{ id, url, status: 'complete' }] : query(filter);
      window.restoreQuery = () => {
        api.tabs.query = query;
      };
    },
    [id, home],
  );
  await check.click();
  await status('ready');
  const trigger = first.locator('.social-action input:checked').first();
  await trigger.click();
  await status('noActions');
  await first.locator('.social-action input').first().check();
  await status('ready');
  const toggle = first.locator('input.switch');
  await toggle.uncheck();
  await status('off');
  await toggle.check();
  await status('ready');
  await app.setViewportSize({ width: 360, height: 760 });
  assert.ok(
    await app.locator('#settings-panel').evaluate((panel) => panel.scrollWidth <= panel.clientWidth + 1),
    'no horizontal overflow at narrow width',
  );
  await app.setViewportSize({ width: 1280, height: 900 });
  await x.goto('about:blank');
  await check.click();
  await status('reload');
  await app.evaluate(() => window.restoreQuery());
  await check.click();
  await status('xNoReply');
  assert.deepEqual(await app.evaluate(() => chrome.storage.local.get('truefav-x-check')), {});
  assert.equal(await app.locator('.post-card').count(), 0);
  assert.deepEqual(errors, []);
  console.log('PASS: SNS diagnostics reflect open tabs and action changes without saving posts.');
} finally {
  await context.close();
}
