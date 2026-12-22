// node scripts/browser-phixiv-redraw-check.mjs [Chrome拡張版フォルダー]
// 模擬応答を保留したまま再描画する。HTTPキャッシュは使わず、同じ画面での再送を数える。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

const extension = resolve(process.argv[2] || process.env.TRUEFAV_BUILD || 'dist');
const site = 'https://www.phixiv.net';
const path = (id) => 'img-master/img/2025/04/01/23/11/30/' + id + '_p0_master1200.jpg';
const known = site + '/i/' + path(456);
const resolved = site + '/i/' + path(789);
const status = site + '/api/v1/statuses/' + 789 * 65536;
const urls = new Map([
  [known, 'knownImage'],
  [status, 'status'],
  [resolved, 'resolvedImage'],
]);
const cards = [
  [
    'https://www.pixiv.net/artworks/456',
    '作品A',
    { pixiv: { previewUrl: 'https://i.pximg.net/c/250x250_80_webp/' + path(456) } },
  ],
  [
    'https://www.pixiv.net/artworks/789',
    '作品B',
    { pixiv: { previewUrl: 'https://embed.pixiv.net/decorate.php?illust_id=789' } },
  ],
  ['https://notes.truefav.invalid/12345678-1234-4567-8123-123456789012', '別のメモ', { memo: '下書き' }],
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

async function check(context) {
  await context.setOffline(true);
  context.setDefaultTimeout(7000);
  const errors = [];
  context.on('weberror', (e) => errors.push(e.error().message));
  const counts = { knownImage: 0, status: 0, resolvedImage: 0 };
  const headers = { 'Cache-Control': 'no-store' };
  const holdStatus = Promise.withResolvers();
  const holdImages = Promise.withResolvers();
  await context.route(/^https?:/, async (route) => {
    const req = route.request();
    const key = urls.get(req.url());
    if (!key || req.method() !== 'GET') {
      errors.push(req.method() + ' ' + req.url());
      return route.abort();
    }
    counts[key]++;
    const sent = await req.allHeaders();
    if (sent.referer || sent.cookie || sent.authorization) errors.push('資格情報または参照元を検出');
    if (key === 'status') {
      await holdStatus.promise;
      return route.fulfill({
        headers,
        json: { id: '789', media_attachments: [{ type: 'image', url: resolved }] },
      });
    }
    await holdImages.promise;
    return route.fulfill({
      headers,
      contentType: 'image/svg+xml',
      body:
        '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="120"><rect width="160" height="120" fill="' +
        (key === 'knownImage' ? 'navy' : 'teal') +
        '"/></svg>',
    });
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const page = await context.newPage();
  const note = page.locator('.post-grid .note-card');
  const covers = page.locator('.post-grid a.pixiv-preview img.artwork-full');
  let ready = false;
  async function report(stage) {
    // カードの再作成後、IntersectionObserver と権限の照合を経て画像が表示される。
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
        ),
    );
    if (ready) {
      await page.waitForFunction(() => {
        const images = [...document.querySelectorAll('.post-grid a.pixiv-preview img.artwork-full')];
        return images.length === 2 && images.every((img) => img.complete && img.naturalWidth > 0);
      });
      await covers.evaluateAll((images) => Promise.all(images.map((img) => img.decode())));
    }
    const boxes = await page.locator('.post-grid a.pixiv-preview').evaluateAll((frames) =>
      frames.map((frame) => {
        const r = frame.getBoundingClientRect();
        return r.top < innerHeight && r.bottom > 0
          ? true
          : { top: r.top, bottom: r.bottom, scrollY, innerHeight };
      }),
    );
    console.log(stage, JSON.stringify(counts));
    assert.deepEqual(boxes, [true, true], '両作品を画面に表示したまま計測する');
    assert.deepEqual(errors, []);
  }
  async function pin(pressed) {
    await note.locator('.card-pin').click();
    await note.locator('.card-pin[aria-pressed="' + pressed + '"]').waitFor();
  }
  async function edit(text) {
    await note.getByRole('button', { name: 'メモを編集', exact: true }).click();
    const form = page.locator('#note-form');
    await form.locator('textarea[name=memo]').fill(text);
    await page.locator('button[form=note-form][type=submit]').click();
    await form.waitFor({ state: 'detached' });
    await note.getByText(text, { exact: true }).waitFor();
  }
  try {
    await page.goto(new URL('/index.html', worker.url()).href);
    await page.locator('.empty-state').waitFor();
    const later = page.locator('#social-start-later');
    if (await later.isVisible()) {
      await later.click();
      await later.waitFor({ state: 'hidden' });
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await records(page, cards);
    await page.evaluate(() => localStorage.setItem('truefav-phixiv-covers', 'on'));
    const initial = Promise.all([page.waitForRequest(known), page.waitForRequest(status)]);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await initial;
    await report('initial');
    await edit('見学の準備');
    await report('save during lookup');
    await pin(true);
    await report('pin during lookup');
    const imageStarted = page.waitForRequest(resolved);
    holdStatus.resolve();
    await imageStarted;
    await report('lookup completed');
    await edit('持ち物を確認');
    await report('save during image load');
    holdImages.resolve();
    ready = true;
    await report('images decoded');
    const before = await covers.elementHandles();
    await pin(false);
    await report('unpin after load');
    await edit('出発は九時');
    await report('save after load');
    await pin(true);
    await report('pin after load');
    await edit('出発は十時');
    await report('save again');
    const kept = await Promise.all(before.map((image) => image.evaluate((node) => node.isConnected)));
    console.log('kept image elements', kept);
    for (const layout of ['compact', 'cards']) {
      await page.locator('.layout-switch [data-layout=' + layout + ']').click();
      await report('layout ' + layout);
    }
    const after = await records(page);
    for (const item of cards.slice(0, 2))
      assert.deepEqual(
        after.find((post) => post.id === item.id),
        item,
      );
    assert.equal(after.find((post) => post.id === cards[2].id)?.memo, '出発は十時');
    assert.deepEqual(counts, { knownImage: 1, status: 1, resolvedImage: 1 }, '同じ画面でのphixiv再送');
    assert.deepEqual(kept, [true, true], '同じ作品の表示中の画像は作り直さない');
    console.log('PASS extension: one request per visible image and one lookup for the legacy card');
  } catch (error) {
    console.error('phixiv redraw', { counts, errors });
    throw error;
  } finally {
    holdStatus.resolve();
    holdImages.resolve();
  }
}

// 一時コピーにだけ権限を設定し、実際のプロフィールや拡張には触れない。
const temp = await realpath(tmpdir());
const directory = await mkdtemp(resolve(temp, 'truefav-phixiv-redraw-'));
try {
  const folder = resolve(directory, 'extension');
  await cp(extension, folder, { recursive: true });
  const file = resolve(folder, 'manifest.json');
  assert.equal(await realpath(file), file);
  const manifest = JSON.parse(await readFile(file, 'utf8'));
  manifest.host_permissions = [site + '/*'];
  await writeFile(file, JSON.stringify(manifest));
  const context = await launchFixture('', folder, { width: 1920, height: 2400 });
  try {
    await check(context);
  } finally {
    await context.close();
  }
} finally {
  assert.equal(dirname(await realpath(directory)), temp);
  await rm(directory, { recursive: true, force: true, maxRetries: 3 });
}
