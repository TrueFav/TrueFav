// node scripts/browser-service-icon-check.mjs [Web版フォルダー]
// 一時プロフィールの架空カードだけを使い、既存の投稿者画像以外への外部リクエストを検出する。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(process.argv[2] || process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const site = 'https://library.invalid';
const missing = 'https://avatars.invalid/missing.webp';
const local =
  'data:image/webp;base64,UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoIAAgAAgA0JaACdLoB+AADsAD+8MQL/yC5YXXI1/8gP+QH/ID/+PIAAAA=';
const examples = [
  [
    'pixiv',
    'https://www.pixiv.net/artworks/456',
    '夏の窓辺',
    '水辺の絵描き',
    { pixiv: { coverCleared: true } },
  ],
  ['youtube', 'https://www.youtube.com/watch?v=Yt_Mock-123', '夜明けの街を歩く', '風景ノート'],
  ['niconico', 'https://www.nicovideo.jp/watch/sm1234', '水彩で描く空', '絵の具の時間'],
  ['seiga', 'https://seiga.nicovideo.jp/seiga/im5678', '春を待つ森', '森のアトリエ'],
  ['instagram', 'https://www.instagram.com/p/Mock123/', '山道の花', '野の写真帳'],
  ['tiktok', 'https://www.tiktok.com/@mock/video/123456789', '雨上がりの街', '散歩日記'],
  ['pixiv', 'https://www.pixiv.net/novel/show.php?id=789', '海辺の一日', '風と栞'],
  ['youtube', 'https://www.youtube.com/shorts/TFmock-4567', '木漏れ日', '短い旅'],
  ['youtube', 'https://youtu.be/TFmock-3456', '波の音', '朝の散歩', { avatarOverride: missing }],
  ['youtube', 'https://www.youtube.com/watch?v=TFmock-2345', '雪の日', '山の小屋', { avatarOverride: local }],
  [null, 'https://example.org/garden', '街角の庭'],
  [null, 'https://youtube.com.example.org/watch?v=Yt_Mock-123', '似たドメインのページ'],
  [null, 'https://drive.google.com/file/d/sample123/view', '写真一覧.pdf'],
];
const items = examples.map(([, url, title, authorOverride, extra], i) => {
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
    ...(authorOverride && { authorOverride }),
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

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  const context = await browser.newContext({
    locale: 'ja-JP',
    viewport: { width: 1366, height: 900 },
    serviceWorkers: 'block',
    offline: true,
  });
  const errors = [];
  let failedAvatars = 0;
  await context.route('**/*', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === site && /^\/(?:assets\/|icons\/)?[\w-][\w.-]*$/.test(url.pathname))
      return route.fulfill({ path: resolve(root, url.pathname.slice(1)) });
    if (req.url() === missing && req.resourceType() === 'image' && req.method() === 'GET') {
      failedAvatars++;
      return route.fulfill({ status: 404, body: '' });
    }
    errors.push(req.url());
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(site + '/index.html');
  await page.locator('.empty-state').waitFor();
  const before = await records(page, items);
  await page.reload();
  await mkdir('test-results/service-icon', { recursive: true });
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const mode of ['cards', 'compact']) {
      await page.locator(`.layout-switch button[data-layout="${mode}"]`).click();
      const grid = page.locator('.post-grid');
      await grid.locator('.bookmark-card').first().waitFor();
      assert.equal(await grid.locator('.bookmark-card').count(), items.length);
      for (const [index, item] of items.entries()) {
        const expected = examples[index][0];
        const card = grid
          .locator('.bookmark-card')
          .filter({ has: page.locator(`input[value="${item.id}"]`) });
        const avatar = card.locator('.avatar.page-icon');
        await avatar.scrollIntoViewIfNeeded();
        if (item.avatarOverride === local) {
          // 手動アイコンのデコード後は、サービスのマークを重ねない。
          await avatar.locator('img').evaluate((img) => img.decode());
          assert.equal(await avatar.locator('img').getAttribute('src'), local);
          assert.equal(await avatar.locator('.service-icon').count(), 0);
        } else if (expected) {
          await avatar.locator('img').waitFor({ state: 'detached' });
          const mark = avatar.locator(`svg.service-icon[data-service="${expected}"]`);
          assert.equal(await mark.count(), 1, item.url);
          assert.ok(await mark.isVisible(), item.url);
          assert.ok(await mark.getAttribute('aria-label'));
          assert.equal(await mark.locator('title').textContent(), await mark.getAttribute('aria-label'));
          assert.ok(await mark.locator('path').evaluate((path) => path.getBBox().width > 0));
          assert.equal(await mark.locator('image').count(), 0);
        } else {
          assert.equal(await avatar.locator('.service-icon').count(), 0);
          assert.ok(await avatar.locator('svg.icon').isVisible(), item.url);
        }
      }
      assert.ok(failedAvatars > 0);
      assert.deepEqual(errors, []);
      assert.deepEqual(await records(page), before);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: `test-results/service-icon/${mode}-${width}.png`,
        animations: 'disabled',
      });
      if (mode === 'compact' && width === 1366) {
        const cards = grid.locator('.bookmark-card');
        const first = await cards.first().boundingBox();
        const third = await cards.nth(2).boundingBox();
        await page.screenshot({
          path: 'test-results/service-icon/services.png',
          clip: {
            x: first.x - 6,
            y: first.y - 6,
            width: first.width + 12,
            height: third.y + third.height - first.y + 12,
          },
        });
      }
      console.log(
        'PASS',
        width,
        mode,
        'service icons, custom and failed avatars, no extra requests or writes',
      );
    }
  }
} finally {
  await browser.close();
}
