import assert from 'node:assert/strict';

// Web・拡張・モバイルで同じ古いカードを3件使用。画像配信元への通信は模擬する。
export async function checkDiscovery(page, open, mobile = false) {
  const imageUrl = 'https://images.example.org/landscape.webp';
  const landscape = await page.evaluate(
    async ({ imageUrl, mobile }) => {
      if (mobile) localStorage.setItem('mobile-thumbnails:main', '1');
      const image = (width, height) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#41807a';
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = '#fee6b9';
        ctx.fillRect(0, 0, width, 8);
        ctx.fillRect(0, height - 8, width, 8);
        return { data: canvas.toDataURL('image/webp').split(',')[1] };
      };
      const images = [image(600, 200), image(200, 600)];
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('truefav');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const tx = db.transaction('posts', 'readwrite');
      const done = new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onabort = reject;
      });
      for (const [index, card] of [
        { title: 'Portrait', attachments: { images, cover: 1 } },
        { title: 'Landscape', pageImage: imageUrl },
        { title: 'Hidden', attachments: { images } },
      ].entries()) {
        const time = new Date(Date.now() - (10 + index) * 86400000).toISOString();
        tx.objectStore('posts').put({
          kind: 'bookmark',
          id: 'discover-' + index,
          url: 'https://garden.example.org/' + index,
          tags: [],
          text: '',
          savedAt: time,
          updatedAt: time,
          ...card,
        });
      }
      await done;
      db.close();
      return images[0].data;
    },
    { imageUrl, mobile },
  );
  const requests = [];
  await page.route(imageUrl, (route) => {
    requests.push(route.request().headers().referer);
    return route.fulfill({ contentType: 'image/webp', body: Buffer.from(landscape, 'base64') });
  });
  await page.reload();
  await open();
  if (await page.locator('.daily-entry').isVisible())
    await page.locator('.daily-switch[data-section=board]').click();
  // 背後の通常一覧も同じサムネイルを使う。概要内には画像を作らない。
  await page.locator('.daily-overview').waitFor();
  assert.equal(await page.locator('.daily-home img').count(), 0);
  const choose = (key) => page.locator('.daily-nav [data-section="' + key + '"]').click();
  await choose('discover');
  const row = (title) => page.locator('.daily-card').filter({ hasText: title });
  for (const [title, ratio] of [
    ['Portrait', 1 / 3],
    ['Landscape', 3],
  ]) {
    const card = row(title);
    await card.scrollIntoViewIfNeeded();
    const img = card.locator('img[src]');
    await img.waitFor({ state: 'attached' });
    await img.scrollIntoViewIfNeeded();
    await img.evaluate((node) => node.decode());
    const box = await img.boundingBox();
    assert(box && box.height >= 50 && Math.abs(box.width / box.height - ratio) < 0.05);
    assert(await card.evaluate((n) => n.scrollWidth <= n.clientWidth + 1 && !n.querySelector('a, button')));
  }
  await row('Hidden').scrollIntoViewIfNeeded();
  assert.equal(await row('Hidden').locator('img').count(), 0);
  assert.ok(requests.length && requests.every((referrer) => !referrer));
  await choose('calendar');
  assert.equal(await page.locator('.daily-cover').count(), 0);
  if (mobile) {
    await page.evaluate(() => localStorage.setItem('mobile-thumbnails:main', '0'));
    await choose('discover');
    await row('Landscape').scrollIntoViewIfNeeded();
    await row('Landscape').locator('.daily-cover').waitFor({ state: 'attached' });
    assert.equal(await row('Landscape').locator('img').count(), 0);
  }
}
