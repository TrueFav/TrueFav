// node scripts/browser-library-favicon-check.mjs [Chrome拡張版フォルダー]
// 使い捨ての拡張とプロフィールでChromeの内部アイコンを取得する。外部通信はすべて拒否する。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { launchSidebarFixture } from './extension-fixture.mjs';

const extension = resolve(process.argv[2] || process.env.TRUEFAV_BUILD || 'dist');
const article = 'https://walk.example/park';
const local =
  'data:image/webp;base64,UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoIAAgAAgA0JaACdLoB+AADsAD+8MQL/yC5YXXI1/8gP+QH/ID/+PIAAAA=';
const items = [
  [article, '公園の散歩道'],
  ['https://www.pixiv.net/artworks/456', '窓辺の絵', { pixiv: { coverCleared: true } }],
  ['https://books.example/shop', '古書店', { avatarOverride: local }],
  ['https://drive.google.com/file/d/sample123/view', '写真一覧.pdf'],
  [
    'https://notes.truefav.invalid/12345678-1234-4567-8123-123456789012',
    '旅のメモ',
    { memo: 'しおりを持つ' },
  ],
].map(([url, title, extra], i) => {
  const savedAt = new Date(Date.UTC(2026, 4, 20, 14, 30 - i)).toISOString();
  return {
    id: 'web-' + createHash('sha256').update(url).digest('hex'),
    kind: 'bookmark',
    url,
    title,
    text: '',
    tags: [],
    savedAt,
    updatedAt: savedAt,
    ...extra,
  };
});

async function records(page, seed) {
  return page.evaluate(
    (entries) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('truefav');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('posts', entries ? 'readwrite' : 'readonly');
          const store = tx.objectStore('posts');
          for (const entry of entries ?? []) store.put(entry);
          const read = store.getAll();
          tx.oncomplete = () => resolve(read.result);
          tx.onabort = () => reject(tx.error);
          db.close();
        };
      }),
    seed,
  );
}

for (const favicon of [false, true]) {
  const { context, worker, close } = await launchSidebarFixture(
    extension,
    { width: 1366, height: 900 },
    { favicon },
  );
  try {
    const errors = [];
    context.on('weberror', (e) => errors.push(e.error().message));
    await context.route(/^https?:/, (route) => {
      errors.push(route.request().url());
      return route.abort();
    });
    const index = new URL('/index.html', worker.url());
    const page = await context.newPage();
    // 試験用の許可済みコピーでは権限が必須になるため、取消・再許可の通知だけを再現する。
    if (favicon)
      await page.addInitScript(() => {
        const api = window.browser?.runtime?.id ? window.browser : chrome;
        const { onAdded, onRemoved } = api.permissions;
        const contains = api.permissions.contains.bind(api.permissions);
        let revoked = false;
        api.permissions.contains = async (p) =>
          revoked && p.permissions?.includes('favicon') ? false : contains(p);
        const track = (event) => {
          const callbacks = new Set();
          const listen = event.addListener.bind(event);
          const stop = event.removeListener.bind(event);
          event.addListener = (fn) => {
            callbacks.add(fn);
            listen(fn);
          };
          event.removeListener = (fn) => {
            callbacks.delete(fn);
            stop(fn);
          };
          return callbacks;
        };
        const added = track(onAdded);
        const removed = track(onRemoved);
        window.testSiteIcons = (enabled) => {
          revoked = !enabled;
          for (const fn of enabled ? added : removed) fn({ permissions: ['favicon'] });
        };
        api.permissions.remove = async (permissions) => {
          window.removedPermission = permissions;
          window.testSiteIcons(false);
          return true;
        };
      });
    await page.goto(index.href);
    await page.locator('.empty-state').waitFor();
    assert.equal(
      await page.evaluate(() => chrome.permissions.contains({ permissions: ['favicon'] })),
      favicon,
    );
    const before = await records(page, items);
    await page.reload();
    const grid = page.locator('.post-grid');
    const avatar = (i) =>
      grid
        .locator('.bookmark-card')
        .filter({
          has: page.locator(`input[value="${items[i].id}"]`),
        })
        .locator('.avatar.page-icon');
    const image = avatar(0).locator('img.library-favicon');
    async function check(enabled) {
      await avatar(0).waitFor();
      if (enabled) {
        await image.scrollIntoViewIfNeeded();
        await image.evaluate((img) => img.decode());
        assert.ok(await image.isVisible());
        const src = new URL(await image.getAttribute('src'));
        assert.equal(src.protocol, 'chrome-extension:');
        assert.equal(src.host, index.host);
        assert.equal(src.pathname, '/_favicon/');
        assert.equal(src.searchParams.get('pageUrl'), article);
        assert.ok(Number(src.searchParams.get('size')) > 0);
        assert.equal(await image.getAttribute('referrerpolicy'), 'no-referrer');
      } else {
        await image.waitFor({ state: 'detached' });
        await avatar(0).locator('svg.icon').waitFor();
      }
      await avatar(1).locator('.service-icon[data-service="pixiv"]').waitFor();
      await avatar(2)
        .locator('img')
        .evaluate((img) => img.decode());
      assert.equal(await avatar(2).locator('img').getAttribute('src'), local);
      await avatar(3).locator('svg.icon').waitFor();
      await avatar(4).locator('svg.icon').waitFor();
      assert.equal(await grid.locator('img.library-favicon').count(), Number(enabled));
      assert.deepEqual(await records(page), before);
      assert.deepEqual(errors, []);
    }
    await check(favicon);
    if (favicon) {
      await page.locator('.layout-switch button[data-layout="compact"]').click();
      await check(true);
      await page.locator('.settings-button').click();
      await page.locator('#settings-tab-advanced').click();
      const icons = page.locator('#settings-panel > [data-setting=siteIcons] input:enabled');
      await icons.and(page.locator(':checked')).waitFor();
      assert.equal(await page.locator('.side-panel-preferences').evaluate((el) => el.open), false);
      await page.evaluate(() => window.testSiteIcons(false));
      await icons.and(page.locator(':not(:checked)')).waitFor();
      await image.waitFor({ state: 'detached' });
      await page.evaluate(() => window.testSiteIcons(true));
      await icons.and(page.locator(':checked')).waitFor();
      await icons.click();
      await icons.and(page.locator(':not(:checked)')).waitFor();
      assert.deepEqual(await page.evaluate(() => window.removedPermission), { permissions: ['favicon'] });
      await page.keyboard.press('Escape');
      await icons.waitFor({ state: 'detached' });
      await check(false);
      await page.evaluate(() => window.testSiteIcons(true));
      await check(true);
    }
    console.log(
      'PASS',
      favicon ? 'Chrome favicon, live revoke and re-grant' : 'no favicon by default',
      'no external requests or card writes',
    );
  } finally {
    await close();
  }
}
