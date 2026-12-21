// 外部通信や個人のクリップボードを使わず、貼り付け・画像の選択・再編集を検証する。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const base = 'https://truefav.invalid';
const site = 'https://news.example.org';
const photo = resolve(root, 'icons/180.png');
const youtube = 'https://www.youtube.com/watch?v=abcdefghijk';
const niconico = 'https://www.nicovideo.jp/watch/sm12345678';
const ytImage = 'https://i.ytimg.com/vi/abcdefghijk/maxresdefault.jpg';
const nicoImage = 'https://nicovideo.cdn.nimg.jp/thumbnails/12345678/12345678.12345678.L';
const wrongVideo = 'https://www.youtube.com/watch?v=other123456';

// 外部の動画を開かず、拡張で取得したサムネイルと誤った動画IDの組み合わせを再現する。
async function videoCards(page, seed = false) {
  const rows = [
    [youtube, ytImage, 'YouTube', 'youtube'],
    [niconico, nicoImage, 'ニコニコ動画', 'niconico'],
    [wrongVideo, ytImage, '別の動画', 'youtube'],
  ].map(([url, pageImage, title, network]) => ({
    id: 'web-' + createHash('sha256').update(url).digest('hex'),
    kind: 'bookmark',
    url,
    pageImage,
    title,
    text: '',
    tags: [],
    social: { network, actions: ['like'] },
    savedAt: '2025-04-02T00:00:00.000Z',
    updatedAt: '2025-04-02T00:00:00.000Z',
  }));
  return page.evaluate(
    ({ rows, seed }) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('truefav');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('posts', seed ? 'readwrite' : 'readonly');
          const store = tx.objectStore('posts');
          if (seed) for (const row of rows) store.put(row);
          const reads = rows.map(({ id }) => store.get(id));
          tx.oncomplete = () => resolve(reads.map((request) => request.result?.pageImage));
          tx.onabort = () => reject(tx.error);
          db.close();
        };
      }),
    { rows, seed },
  );
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME || undefined,
  headless: true,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});

async function check(mobile) {
  const mode = mobile ? 'mobile' : 'desktop';
  const context = await browser.newContext({
    locale: 'ja-JP',
    viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
    serviceWorkers: 'block',
  });
  context.setDefaultTimeout(7000);
  const errors = [];
  const visits = [];
  const videoVisits = [];
  let brokenVideo = false;
  let broken = false;
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  context.on('weberror', (e) => errors.push(e.error().message));
  await context.addCookies([{ name: 'ignored', value: 'synthetic', url: site }]);
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const file = url.pathname.slice(1) || 'index.html';
    if (url.origin === base && /^(?:(?:icons|assets)\/)?[\w-][\w.-]*$/.test(file))
      return route.fulfill({ path: resolve(root, file) });
    if (req.resourceType() === 'image' && [ytImage, nicoImage].includes(req.url())) {
      videoVisits.push(req.url());
      if (await req.headerValue('referer')) errors.push('Unexpected video referrer');
      if (brokenVideo && req.url() === ytImage) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ path: photo, headers: { 'Cache-Control': 'no-store' } });
    }
    if (url.origin === site) {
      visits.push(file);
      const headers = await req.allHeaders();
      if (headers.referer || (req.resourceType() === 'fetch' && headers.cookie))
        errors.push('Unexpected header on ' + file);
      if (file === 'preview.png') return broken ? route.abort() : route.fulfill({ path: photo });
      if (file === 'missing.png') return route.abort();
      if (file === 'slow') await pending;
      if (['story', 'slow', 'closed', 'twitter', 'missing'].includes(file)) {
        const tag =
          file === 'twitter'
            ? '<meta name="twitter:image" content="/preview.png">'
            : '<meta property="og:image" content="./' +
              (file === 'missing' ? 'missing' : 'preview') +
              '.png">';
        return route.fulfill({
          contentType: 'text/html',
          headers: { 'access-control-allow-origin': file === 'closed' ? site : '*' },
          body:
            '<head>' +
            tag +
            '<script src="/forbidden.js"></script></head><body><img src="/forbidden.png"></body>',
        });
      }
    }
    errors.push('Unexpected request ' + req.url());
    return route.abort();
  });

  const page = await context.newPage();
  const form = page.locator('#bookmark-form');
  const input = form.locator('input[type=url]');
  const auto = form.locator('.page-image-auto input');
  const choice = form.locator('.tf-use-image input');
  const find = form.getByRole('button', { name: 'ページの画像を探す' });
  const hint = form.locator('.page-image-editor .field-hint');
  const save = page.getByRole('button', { name: '保存する', exact: true });
  const card = page.locator('.post-card').filter({ hasText: 'テスト記事' });
  const thumb = card.locator('.page-image-preview img');
  const shot = (step) => page.screenshot({ path: 'test-results/page-image/' + mode + '-' + step + '.png' });
  const paste = (url) =>
    input.evaluate((node, url) => {
      node.value = url;
      node.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: url }));
    }, url);
  async function newPage() {
    await page.goto(base);
    await page.locator('.empty-state').getByRole('button', { name: 'URLを貼り付ける' }).click();
    await form.getByLabel('タイトル', { exact: true }).fill('テスト記事');
    await input.focus();
  }
  async function edit() {
    await card.getByRole('button', { name: 'ブックマークを編集' }).click();
  }
  async function saved() {
    await save.click();
    await form.waitFor({ state: 'detached' });
    await page.reload();
    await card.waitFor();
  }
  try {
    await newPage();
    assert.equal(await auto.isChecked(), true);
    await input.fill(site + '/story');
    await find.waitFor();
    for (const excluded of [
      youtube,
      niconico,
      'https://youtu.be/abcdefghijk',
      'https://nico.ms/sm12345678',
      'https://drive.google.com/file/d/abc/view',
      'https://x.com/user/status/1',
      'https://127.0.0.1/',
      site + '/secret?token=x',
    ]) {
      await paste(excluded);
      assert.equal(await form.locator('.page-image-editor').isVisible(), false);
    }
    const slow = page.waitForRequest((r) => r.url() === site + '/slow');
    await paste(site + '/slow');
    await slow;
    await paste(site + '/closed');
    release();
    await hint.filter({ hasText: '取得できませんでした' }).waitFor();
    assert.deepEqual(visits, ['slow', 'closed']);
    assert.equal(await choice.count(), 0);
    await paste(site + '/missing');
    await form.getByText('画像を表示できません。', { exact: false }).waitFor();
    assert.ok(await choice.isDisabled());
    assert.ok(await save.isEnabled());
    await paste(site + '/story');
    await choice.waitFor();
    await page.waitForFunction(() => document.querySelector('.tf-use-image input:enabled'));
    assert.equal(await choice.isChecked(), false);
    await choice.check();
    assert.ok(await form.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await shot('editor');
    await saved();
    await thumb.waitFor();
    assert.equal(await thumb.getAttribute('src'), site + '/preview.png');
    await page.waitForFunction(() => document.querySelector('.page-image-preview img')?.naturalWidth > 0);
    await shot('card');
    broken = true;
    await page.reload();
    await card.waitFor();
    await page.waitForFunction(() => !document.querySelector('.page-image-preview'));
    await edit();
    assert.equal(await choice.isChecked(), true);
    await choice.uncheck();
    broken = false;
    await saved();
    assert.equal(await thumb.count(), 0);
    await edit();
    assert.equal(await choice.count(), 0);
    assert.equal(visits.filter((v) => v === 'story').length, 1);
    await find.click();
    await choice.waitFor();
    assert.equal(await choice.isChecked(), false);
    await saved();
    assert.equal(await thumb.count(), 0);
    assert.deepEqual(errors, []);
    await page.getByRole('button', { name: 'URLを追加', exact: true }).first().click();
    await paste(site + '/closed');
    await hint.filter({ hasText: '取得できませんでした' }).waitFor();
    await saved();
    await page.locator('.page-title[href="' + site + '/closed"]').waitFor();
    assert.equal(await page.locator('.page-image-preview').count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS', mode, 'OGP, opt-in thumbnail, removal, CORS, stale and unavailable images');
    if (!mobile) {
      await page.getByRole('button', { name: 'URLを追加', exact: true }).first().click();
      await auto.uncheck();
      await page.reload();
      await page.getByRole('button', { name: 'URLを追加', exact: true }).first().click();
      assert.equal(await auto.isChecked(), false);
      await paste(site + '/twitter');
      await find.waitFor();
      assert.equal(visits.includes('twitter'), false);
      await find.click();
      await page.waitForFunction(() => document.querySelector('.tf-use-image input:enabled'));
      await choice.check();
      await form.locator('.tf-picker').setInputFiles(photo);
      await form.locator('.tf-images .tf-row').waitFor();
      assert.equal(await choice.isVisible(), false);
      await saved();
      assert.equal(await page.locator('.page-image-preview').count(), 0);
      assert.deepEqual(errors, []);
      console.log('PASS manual lookup, preference, Twitter Card, manual attachment priority');
    }
    assert.deepEqual(videoVisits, []);
    await videoCards(page, true);
    await page.reload();
    const video = (url) =>
      page.locator('.post-card').filter({ has: page.locator('a.page-title[href="' + url + '"]') });
    for (const [url, src, source] of [
      [youtube, ytImage, 'YouTube'],
      [niconico, nicoImage, 'ニコニコ動画'],
    ]) {
      const entry = video(url);
      const link = entry.locator('a.video-thumbnail');
      await link.scrollIntoViewIfNeeded();
      const image = link.locator('img[src="' + src + '"]');
      await image.evaluate((img) => img.decode());
      assert.equal(await image.getAttribute('referrerpolicy'), 'no-referrer');
      assert.equal(await image.evaluate((img) => getComputedStyle(img).objectFit), 'contain');
      assert.equal(await link.getAttribute('href'), url);
      assert.equal(await entry.locator('a.original-link').getAttribute('href'), url);
      assert.ok((await entry.locator('a.original-link').textContent()).includes(source));
    }
    await video(wrongVideo).waitFor();
    assert.equal(await video(wrongVideo).locator('.page-image-preview').count(), 0);
    assert.deepEqual(new Set(videoVisits), new Set([ytImage, nicoImage]));

    // 読み込みに失敗した後も、元動画は開けて画像の解除が可能。
    brokenVideo = true;
    const failed = page.waitForResponse((r) => r.url() === ytImage && r.status() === 404);
    await page.reload();
    await video(youtube).scrollIntoViewIfNeeded();
    await failed;
    await video(youtube).locator('.page-image-preview').waitFor({ state: 'detached' });
    assert.equal(await video(youtube).locator('a.page-title').textContent(), 'YouTube');
    await video(youtube).getByRole('button', { name: 'ブックマークを編集' }).click();
    assert.ok(await choice.isChecked());
    assert.equal(await find.count(), 0);
    await choice.uncheck();
    await saved();
    assert.equal((await videoCards(page))[0], '');
    brokenVideo = false;

    // 手動添付を選んだカードでは、再表示時に動画の画像を読み込まない。
    await video(niconico).getByRole('button', { name: 'ブックマークを編集' }).click();
    assert.ok(await choice.isChecked());
    await form.locator('.tf-picker').setInputFiles(photo);
    await form.locator('.tf-images .tf-row').waitFor();
    assert.equal(await choice.isVisible(), false);
    await saved();
    videoVisits.length = 0;
    await page.reload();
    await video(niconico).locator('.attached-preview').waitFor();
    await video(youtube).waitFor();
    assert.equal(await page.locator('.video-thumbnail').count(), 0);
    assert.deepEqual(videoVisits, []);
    assert.deepEqual(errors, []);
    console.log(
      'PASS',
      mode,
      'saved video URLs only, original links, unavailable images, removal, manual priority',
    );
  } catch (e) {
    await shot('error').catch(() => {});
    console.log('Page visits', visits, errors);
    throw e;
  } finally {
    release();
    await context.close();
  }
}

try {
  for (const mobile of [false, true]) await check(mobile);
} finally {
  await browser.close();
}
