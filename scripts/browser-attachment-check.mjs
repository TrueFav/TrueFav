// 同じPNGを、WebPを書き出せる環境とPNGやnullが返る環境で添付して保存する。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const base = 'https://truefav.invalid/';

async function check(browser, mobile, encoding) {
  const context = await browser.newContext({
    locale: 'ja-JP',
    viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
    offline: true,
    serviceWorkers: 'block',
  });
  context.setDefaultTimeout(10000);
  const errors = [];
  context.on('weberror', (e) => errors.push(e.error().message));
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    const file = url.pathname.slice(1) || 'index.html';
    if (url.origin + '/' === base && /^(?:(?:icons|assets)\/)?[\w-][\w.-]*$/.test(file))
      return route.fulfill({ path: resolve(root, file) });
    errors.push('配信対象外へのリクエスト ' + url.origin);
    return route.abort();
  });

  const page = await context.newPage();
  await page.addInitScript((encoding) => {
    const original = HTMLCanvasElement.prototype.toBlob;
    window.webpResults = [];
    HTMLCanvasElement.prototype.toBlob = function (done, type, quality) {
      if (type !== 'image/webp') return original.call(this, done, type, quality);
      original.call(
        this,
        (blob) => {
          const result = encoding === null ? null : blob;
          window.webpResults.push(result?.type ?? null);
          done(result);
        },
        encoding ?? type,
        quality,
      );
    };
  }, encoding);
  await page.goto(base);
  await page.locator('.empty-state').getByRole('button', { name: 'URLを貼り付ける' }).click();
  const form = page.locator('#bookmark-form');
  await form.locator('input[type=url]').fill('https://example.org/test');
  await form.getByLabel('タイトル', { exact: true }).fill('画像添付の確認');
  await form.locator('[name=author]').fill('テスト作者');
  const save = page.getByRole('button', { name: '保存する', exact: true });
  const card = page.locator('.post-card').filter({ hasText: '画像添付の確認' });
  if (!mobile) {
    // PCでは既存カードの編集時に添付する。新規保存時と処理が異なる。
    await save.click();
    await card.waitFor();
    await page.reload();
    await card.getByRole('button', { name: 'ブックマークを編集' }).click();
  }

  // 名前や撮影情報の入っていない、透過部分を含む縦長の画像を端末内で作る。
  const png = await page.evaluate((mobile) => {
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 1600;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#1c6eb2';
    ctx.fillRect(0, 80, 800, 1440);
    ctx.fillStyle = 'rgba(28, 110, 178, 0.5)';
    ctx.fillRect(400, 0, 400, 80);
    ctx.fillStyle = '#f78321';
    ctx.fillRect(160, 560, 480, 480);
    if (!mobile) {
      // 固定の乱数列で模様を足す。PNGエンコーダーごとの容量の差を行数で調整する。
      const noise = ctx.createImageData(800, 300);
      let seed = 101;
      for (let i = 0; i < noise.data.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        noise.data[i] = i % 4 === 3 ? 255 : seed >>> 24;
      }
      let low = 1;
      let high = noise.height;
      while (low <= high) {
        const rows = Math.floor((low + high) / 2);
        ctx.fillStyle = '#1c6eb2';
        ctx.fillRect(0, 90, 800, noise.height);
        ctx.putImageData(noise, 0, 90, 0, 0, 800, rows);
        const content = canvas.toDataURL('image/png').split(',')[1];
        const diff = content.length * 0.75 - 411 * 1024;
        if (Math.abs(diff) < 2048) return content;
        if (diff < 0) low = rows + 1;
        else high = rows - 1;
      }
    }
    return canvas.toDataURL('image/png').split(',')[1];
  }, mobile);
  const file = { name: 'test.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') };
  if (!mobile) assert.ok(Math.abs(file.buffer.length / 1024 - 411) <= 4);
  await form.locator('.tf-picker').setInputFiles(file);
  await form.locator('.tf-thumb, .tf-message.error').waitFor();
  const message = await form.locator('.tf-message').textContent();
  await form.locator('.tf-avatar-file').setInputFiles(file);
  const avatarStatus = form.locator('.tf-author:not([aria-busy]) > .tf-author-status');
  await avatarStatus.waitFor();
  const avatarMessage = await avatarStatus.textContent();
  const results = await page.evaluate(() => window.webpResults);
  const mode = mobile ? 'mobile new card' : 'desktop existing card';
  console.log(mode, file.buffer.length, 'bytes', results, message || 'attachment OK', avatarMessage);
  assert.ok(results.includes(encoding));
  assert.equal(message, '');
  assert.equal(await form.locator('.tf-share input:checked').count(), 0);
  const cover = await form.locator('.tf-row.cover .tf-thumb').getAttribute('src');
  const avatar = await form.locator('.tf-author-preview img').getAttribute('src');
  await save.click();
  await form.waitFor({ state: 'detached' });
  await card.locator('.attached-preview img').waitFor();
  await page.reload();
  for (const [selector, src, width, height, kib] of [
    ['.attached-preview img', cover, 640, 1280, 128],
    ['.avatar img', avatar, 192, 192, 32],
  ]) {
    const img = card.locator(selector);
    assert.equal(await img.getAttribute('src'), src);
    assert.match(src, /^data:image\/webp;base64,/);
    const data = Buffer.from(src.split(',')[1], 'base64');
    assert.equal(data.toString('ascii', 8, 12), 'WEBP');
    assert.ok(data.length <= kib * 1024);
    await img.scrollIntoViewIfNeeded();
    // 変換結果が読めても、白紙や色の取り違え、透過の消失があるときは検出する。
    const pixels = await img.evaluate(async (img) => {
      await img.decode();
      const canvas = document.createElement('canvas');
      const width = (canvas.width = img.naturalWidth);
      const height = (canvas.height = img.naturalHeight);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      return {
        width,
        height,
        center: [...ctx.getImageData(width / 2, height / 2, 1, 1).data],
        corner: [...ctx.getImageData(2, 2, 1, 1).data],
        topRightAlpha: ctx.getImageData(width - 3, 2, 1, 1).data[3],
      };
    });
    if (!mobile && width !== height) {
      assert.ok(pixels.width > 0 && pixels.width <= width && pixels.height <= height);
      assert.ok(Math.abs(pixels.width * 2 - pixels.height) <= 1);
    } else {
      assert.deepEqual([pixels.width, pixels.height], [width, height]);
    }
    assert.ok(pixels.center[0] > 200 && pixels.center[2] < 80 && pixels.center[3] === 255);
    if (width === height) {
      assert.ok(pixels.corner[2] > 140 && pixels.corner[0] < 80);
      assert.equal(pixels.topRightAlpha, 255);
    } else {
      assert.equal(pixels.corner[3], 0);
      assert.ok(Math.abs(pixels.topRightAlpha - 128) <= 1);
    }
  }
  await context.close();
  assert.deepEqual(errors, []);
  console.log('PASS:', mode, encoding, 'attachment and avatar after reload');
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME || undefined,
  headless: true,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  for (const mobile of [false, true]) {
    for (const encoding of mobile ? ['image/webp', 'image/png'] : ['image/webp', 'image/png', null]) {
      try {
        await check(browser, mobile, encoding);
      } catch (error) {
        console.error(mobile ? 'mobile' : 'desktop', encoding, error.message);
        process.exitCode = 1;
      }
    }
  }
} finally {
  await browser.close();
}
