// 隔離したプロファイルで、別拡張からの実際のメッセージだけでサイドバーを開く。
// 本体の試験用コピーに付けるサイト権限は sidebar.example のみ。
import assert from 'node:assert/strict';
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launchSidebarFixture } from './extension-fixture.mjs';

const main = resolve(process.env.TRUEFAV_BUILD || 'dist');
const { context, worker, siteUrl, close } = await launchSidebarFixture(main, { width: 1160, height: 760 });
const target = new URL(worker.url()).hostname;
const request = 'truefav.sidebar.open';
const ungranted = 'https://ungranted.example/other';
const errors = [];
let dir;

// 拒否時は応答なしでもよい。URLやカード等を含む応答は受け付けない。
function denied(result) {
  assert.ok(result == null || result === false, '拒否時の応答は空または false');
}

try {
  context.on('weberror', (event) => errors.push(event.error().message));
  await context.route(/^https?:/, (route) => {
    const req = route.request();
    if (req.isNavigationRequest() && [siteUrl, ungranted].includes(req.url()))
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>Example</title><link rel="icon" href="data:,"><p>Example</p>',
      });
    errors.push('Unexpected request: ' + req.url());
    return route.abort();
  });

  // 同じ拡張IDでも閲覧ページで動くスクリプトと拡張自身のワーカーを区別する。
  dir = await mkdtemp(join(tmpdir(), 'truefav-sidebar-caller-'));
  await writeFile(
    join(dir, 'manifest.json'),
    JSON.stringify({
      manifest_version: 3,
      name: 'Sidebar caller fixture',
      version: '1.0',
      background: { service_worker: 'background.js', type: 'module' },
      content_scripts: [{ matches: [siteUrl], js: ['content.js'] }],
    }),
  );
  await copyFile(resolve('scripts/open-truefav-sidebar.mjs'), join(dir, 'open-truefav-sidebar.mjs'));
  await writeFile(
    join(dir, 'background.js'),
    "import { openTrueFavSidebar } from './open-truefav-sidebar.mjs'; self.openSidebar = openTrueFavSidebar; chrome.runtime.onInstalled.addListener(() => {});",
  );
  await writeFile(
    join(dir, 'content.js'),
    `chrome.runtime.sendMessage(${JSON.stringify(target)}, ${JSON.stringify(request)})
      .catch(() => null)
      .then(reply => document.documentElement.dataset.reply = JSON.stringify(reply ?? null));`,
  );
  const session = await context.browser().newBrowserCDPSession();
  const { id } = await session.send('Extensions.loadUnpacked', { path: dir });
  const match = (sw) => new URL(sw.url()).hostname === id;
  const caller = context.serviceWorkers().find(match) ?? (await context.waitForEvent('serviceworker', match));
  const open = () => caller.evaluate((to) => self.openSidebar(to), target);
  const send = (message = request) =>
    caller.evaluate(
      ([to, message]) => chrome.runtime.sendMessage(to, message).catch(() => null),
      [target, message],
    );

  const library = await context.newPage();
  await library.goto(new URL('/index.html', worker.url()).href);
  await library.locator('.empty-state').waitFor();
  await library.getByRole('button', { name: 'URLを追加', exact: true }).click();
  const form = library.locator('#bookmark-form');
  await form.locator('input[type=url]').fill('https://sample.example/book');
  await form.getByLabel('タイトル', { exact: true }).fill('架空の古書店');
  await library.getByRole('dialog').getByRole('button', { name: '保存する', exact: true }).click();
  await form.waitFor({ state: 'detached' });
  await library.locator('.settings-button').click();
  await library.locator('#settings-tab-advanced').click();
  await library.locator('.side-panel-preferences > summary').click();
  await library.locator('.sidebar-access > summary').click();
  const input = library.locator('#sidebar-access-id');
  const add = library.locator('.sidebar-access button[type=submit]');
  const remove = library.locator('.sidebar-access li button');
  await input.fill('invalid');
  await add.click();
  assert.equal(await input.getAttribute('aria-invalid'), 'true');
  assert.equal(await remove.count(), 0);

  const site = await context.newPage();
  const count = context.pages().length;
  const absent = async () => {
    assert.equal(await site.locator('html > div').count(), 0);
    assert.equal(context.pages().length, count, '拒否時は一覧タブを増やさない');
    assert.ok(await site.evaluate(() => !document.hidden), '拒否時は一覧タブへ切り替えない');
  };
  await site.goto(siteUrl);
  await site.bringToFront();
  assert.equal(await open(), false);
  denied(await send());
  await absent();
  await library.bringToFront();
  await input.fill(id);
  await add.click();
  await remove.waitFor();
  assert.equal(await library.locator('.sidebar-access li code').textContent(), id);
  await input.fill(id.toUpperCase());
  await add.click();
  await library.locator('#sidebar-access-id[aria-invalid=true]').waitFor();
  assert.equal(await library.locator('.sidebar-access li').count(), 1);
  await input.fill('');
  if (process.env.TRUEFAV_SCREENSHOTS) {
    await library
      .locator('.sidebar-access')
      .screenshot({ path: join(process.env.TRUEFAV_SCREENSHOTS, 'access.png') });
  }

  await site.bringToFront();
  await site.goto(ungranted);
  denied(await send());
  await absent();
  await site.goto(siteUrl);
  await site.locator('html[data-reply]').waitFor({ state: 'attached' });
  denied(JSON.parse(await site.locator('html').getAttribute('data-reply')));
  denied(
    await site.evaluate(
      ([to, command]) => globalThis.chrome?.runtime?.sendMessage?.(to, command).catch(() => null),
      [target, request],
    ),
  );
  denied(await send({ type: 'truefav.new-tab.cards' }));
  denied(await send({ type: request, url: ungranted }));
  await absent();

  // 本体のフレームにはカードが見えるが、送信側には真偽値だけが届く。
  assert.equal(await open(), true);
  const url = /\/page-panel\.html$/;
  const panel = site.frame({ url }) ?? (await site.waitForEvent('framenavigated', (f) => url.test(f.url())));
  await panel.locator('a.panel-item').getByText('架空の古書店').waitFor();
  assert.equal(await site.evaluate(() => document.body.innerText.includes('架空の古書店')), false);
  const search = panel.locator('input[type=search]');
  await search.fill('古書店');
  assert.equal(await send(), true);
  assert.equal(await search.inputValue(), '古書店', 'もう一度開いても閉じず、検索を維持する');
  assert.equal(await site.locator('html > div').count(), 1);

  await library.bringToFront();
  await remove.click();
  await remove.waitFor({ state: 'detached' });
  await site.bringToFront();
  await site.reload();
  assert.equal(await open(), false);
  denied(await send());
  await absent();
  assert.deepEqual(errors, []);
  console.log('PASS 外部拡張の許可・解除、送信元とサイトの制限、応答の最小化、再表示で検索を維持');
} finally {
  try {
    await close();
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}
