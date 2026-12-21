// node scripts/browser-capture-warning-check.mjs [展開済みの拡張版フォルダー]
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

const home = 'https://x.com/home';
// 時刻リンクがなくなった投稿と正常な投稿を同じタブに用意する。
function post(id, pressed = false) {
  const stamp =
    id === 'normal'
      ? '<a href="/fixture/status/451"><time>昨日</time></a>'
      : id === 'recover'
        ? '<header><a href="/fixture/status/831?ref=demo" rel="bookmark">昨日</a></header>'
        : '昨日';
  const label = id === 'missed' ? '3件のいいね。いいねする' : pressed ? 'Unlike' : 'Like';
  return `<article><a href="/fixture">架空の投稿者</a> ${stamp}
    <div lang="ja" dir="auto">架空の投稿</div>
    <div role="group"><button id="${id}" aria-label="${label}"
      aria-pressed="${pressed}">${id}</button></div></article>`;
}
const fixture = `<!doctype html><html lang="ja"><meta charset="utf-8">
  <style>article{padding:6px}button{padding:4px}</style><body>
  ${post('script')}${post('undo', true)}${post('rollback')}${post('missed')}${post('recover')}${post('normal')}
  <script>
    for (const button of document.querySelectorAll('button')) {
      const select = (value) => {
        button.setAttribute('aria-pressed', String(value));
        button.setAttribute('aria-label', button.id === 'missed' && value ? '4件のいいね' : value ? 'Unlike' : 'Like');
      };
      button.onclick = () => {
        select(button.getAttribute('aria-pressed') === 'false');
        if (button.id === 'rollback') setTimeout(() => select(false), 100);
      };
    }
  </script></body></html>`;

const context = await launchFixture('', resolve(process.argv[2] || process.env.TRUEFAV_BUILD || 'dist'), {
  width: 1280,
  height: 900,
});
try {
  await context.setOffline(true);
  await context.route(/^https?:/, (route) => {
    const request = route.request();
    if (request.url() === home && request.method() === 'GET')
      return route.fulfill({ contentType: 'text/html', body: fixture });
    return route.abort();
  });
  const errors = [];
  context.on('weberror', (event) => errors.push(event.error().message));
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const app = await context.newPage();
  await app.goto(new URL('index.html', worker.url()).href);
  await app.locator('.settings-button').click();
  await app.getByRole('tab', { name: 'SNS連携', exact: true }).click();
  await app.getByLabel('Xと連携', { exact: true }).and(app.locator(':enabled')).waitFor();
  await app.getByLabel('Xと連携', { exact: true }).check();
  await app.getByLabel('Xのいいね', { exact: true }).check();
  await app
    .locator('#settings-panel label.setting-row')
    .filter({ has: app.getByText('保存前に内容を確認', { exact: true }) })
    .locator('input')
    .check();

  const [x, id] = await Promise.all([
    context.waitForEvent('page'),
    app.evaluate(async () => (await chrome.tabs.create({ url: 'about:blank' })).id),
  ]);
  await x.setViewportSize({ width: 320, height: 740 });
  await x.goto(home);
  // 起動直後のタブで設定の受け取りが終わるまで待ち、診断の返信も必要最小限か確認する。
  const reply = await app.waitForFunction(
    async (id) => {
      const response = await chrome.tabs
        .sendMessage(id, { type: 'CHECK_SOCIAL_CONNECTION' }, { frameId: 0 })
        .catch(() => undefined);
      return response?.network === 'x' && response.actions.includes('like') && response;
    },
    id,
    { polling: 100 },
  );
  const initial = await reply.jsonValue();
  assert.deepEqual(Object.keys(initial).sort(), ['actions', 'network']);
  const warning = x.locator('#truefav-capture-warning');
  const panel = x.locator('#truefav-capture-panel');
  const check = app.getByRole('button', { name: '状態を再確認', exact: true });
  const site = app.locator('.social-site').filter({ has: app.getByLabel('Xと連携', { exact: true }) });
  async function diagnose(expected) {
    await app.bringToFront();
    await check.click();
    await site
      .locator(expected.map((state) => '.social-site-status[data-status="' + state + '"]').join(','))
      .waitFor();
    assert.equal(await app.locator('.post-card').count(), 0);
    await x.bringToFront();
  }
  // 監視が有効になるまで実際の設定照会で待つ。タブ検索の権限がない場合はXからの応答で確認する。
  const ready = ['xResponded', 'ready'];
  await diagnose(ready);
  await x.locator('#script').evaluate((button) => button.click());
  await x.locator('#undo').click();
  await x.locator('#rollback').click();
  await x.waitForTimeout(2700);
  for (const [id, expected] of [
    ['script', 'true'],
    ['undo', 'false'],
    ['rollback', 'false'],
  ])
    assert.equal(await x.locator('#' + id).getAttribute('aria-pressed'), expected);
  assert.equal(await warning.count(), 0);
  assert.equal(await panel.count(), 0);

  await x.locator('#missed').click();
  await warning.waitFor();
  if (process.env.TRUEFAV_WARNING_SCREENSHOT)
    await x.screenshot({ path: process.env.TRUEFAV_WARNING_SCREENSHOT });
  const rect = await warning.boundingBox();
  assert.ok(
    rect && rect.x >= 0 && rect.x + rect.width <= 320 && rect.y >= 0 && rect.y + rect.height <= 740,
    '警告が狭い画面に収まる',
  );
  assert.equal(await panel.count(), 0);
  await diagnose(['captureWarning']);
  const failed = await app.evaluate(
    (id) => chrome.tabs.sendMessage(id, { type: 'CHECK_SOCIAL_CONNECTION' }, { frameId: 0 }),
    id,
  );
  assert.deepEqual(failed, { ...initial, captureWarning: true }, '診断に投稿・URL・操作履歴を含めない');

  // 正常な保存確認が出れば検出は回復。そこで利用者がキャンセルしても保存失敗にはならない。
  await x.locator('#normal').click();
  await panel.waitFor();
  await warning.waitFor({ state: 'detached' });
  await x.keyboard.press('Escape');
  await panel.waitFor({ state: 'detached' });
  await x.waitForTimeout(2700);
  assert.equal(await warning.count(), 0);
  await diagnose(ready);
  // Chromeの閉じたShadow DOMにも、キーボードで実際にフォーカスして操作する。
  const recover = async (name) => {
    await x.bringToFront();
    await x.reload();
    await app.waitForFunction(
      (tab) =>
        chrome.tabs
          .sendMessage(tab, { type: 'CHECK_SOCIAL_CONNECTION' }, { frameId: 0 })
          .then((response) => !!response?.actions.includes('like'))
          .catch(() => false),
      id,
    );
    await x.locator('#' + name).click();
    await warning.waitFor();
    await x.locator('#normal').focus();
    await x.keyboard.press('Tab');
    await x.waitForFunction(() => document.activeElement?.id === 'truefav-capture-warning');
    await x.keyboard.press('Tab');
    await x.keyboard.press('Enter');
    await warning.waitFor({ state: 'detached' });
    assert.ok(await app.evaluate(async () => (await chrome.tabs.getCurrent()).active));
    assert.ok(!app.url().includes('status'));
  };
  await app.bringToFront();
  await app.keyboard.press('Escape');
  await app.locator('#settings-panel').waitFor({ state: 'hidden' });
  await recover('missed');
  const form = app.locator('#bookmark-form');
  assert.equal(await form.count(), 0, 'リンク不明のときは一覧だけ');
  await recover('recover');
  const address = form.locator('input[type=url]');
  await address.waitFor();
  assert.equal(await address.inputValue(), 'https://x.com/fixture/status/831');
  assert.equal(await app.locator('.post-card').count(), 0, '本人の確認前には保存しない');
  await app.keyboard.press('Escape');
  await form.waitFor({ state: 'hidden' });
  assert.equal(await app.locator('.post-card').count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    'PASS: Xの自動保存警告、320px表示、設定での再確認、誤警告の抑制、正常な確認画面とキャンセル後の回復。',
  );
} finally {
  await context.close();
}
