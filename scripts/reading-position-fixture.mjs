import assert from 'node:assert/strict';

// 検証専用の空のブラウザーで作った一覧に同じ長文を追加する。記事の取得先には接続しない。
export async function checkReadingPosition(page, mobile = false) {
  const ids = await page.evaluate(async () => {
    const ids = {};
    const body = Array.from(
      { length: 120 },
      (_, i) => '第' + (i + 1) + '段落　読み進めてからまたここへ。',
    ).join('\n\n');
    const savedAt = new Date().toISOString();
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open('truefav');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    for (const note of [true, false]) {
      const url = note
        ? 'https://notes.truefav.invalid/aaaaaaaa-1111-4333-8444-aaaaaaaaaaaa'
        : 'https://example.org/read-fixture';
      const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url));
      const id = 'web-' + Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
      ids[note ? 'memo' : 'article'] = id;
      const card = {
        id,
        kind: 'bookmark',
        savedAt,
        updatedAt: savedAt,
        url,
        title: note ? 'Reading A' : 'Reading B',
        text: '',
        tags: [],
        daily: { resume: savedAt },
      };
      const tx = db.transaction(['posts', 'meta'], 'readwrite');
      if (note) card.memo = body;
      else {
        tx.objectStore('meta').put(body, 'article-body:' + id);
        tx.objectStore('meta').put(
          { id, length: body.length, truncated: false, bytes: body.length, bits: new Uint32Array(256) },
          'article-index:' + id,
        );
      }
      tx.objectStore('posts').put(card);
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onabort = reject;
      });
    }
    db.close();
    return ids;
  });
  const dialog = page.locator(mobile ? '#sheet[open]' : 'dialog.card-detail[open]');
  const scroll = mobile ? dialog : dialog.locator('.dialog-body');
  const close = () => (mobile ? dialog.locator('.close').first().click() : page.keyboard.press('Escape'));
  for (const [title, part] of [
    ['Reading A', 'memo'],
    ['Reading B', 'article'],
  ]) {
    await page.reload();
    const card = page.locator(mobile ? '#cards article' : '.post-grid .post-card').filter({ hasText: title });
    const open = () =>
      card
        .first()
        .locator(mobile ? '.open' : '.card-detail-open')
        .click();
    await open();
    if (part === 'article') await dialog.locator('[data-reading-article] summary').click();
    const content = dialog.locator('[data-reading-part="' + part + '"]');
    await content.waitFor();
    const height = await scroll.evaluate((el) => el.clientHeight);
    const before = await scroll.evaluate((el) => (el.scrollTop = Math.floor(el.scrollHeight * 0.5)));
    assert(before > height);
    await page.waitForTimeout(180);
    // タグの行が増えるとヘッダーの高さが変わる。スクロール量ではなく本文の表示位置を比較する。
    const bodyTop = await content.evaluate((el) => el.getBoundingClientRect().top);
    await close();
    await dialog.waitFor({ state: 'hidden' });
    // close イベントで行う書き込みが終わってから再起動する。
    await page.waitForFunction(async (part) => {
      const db = await new Promise((resolve) => {
        const request = indexedDB.open('truefav');
        request.onsuccess = () => resolve(request.result);
      });
      const query = db
        .transaction('meta')
        .objectStore('meta')
        .getAll(IDBKeyRange.bound('reading-position:', 'reading-position;'));
      const rows = await new Promise((resolve) => {
        query.onsuccess = () => resolve(query.result);
      });
      db.close();
      return rows.some((row) => row.part === part);
    }, part);
    // 同期でタグだけが変わったときも、同じカードの本文で再開する。
    await page.evaluate(async (id) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('truefav');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const tx = db.transaction('posts', 'readwrite');
      const posts = tx.objectStore('posts');
      const query = posts.get(id);
      query.onsuccess = () =>
        posts.put({ ...query.result, tags: ['読書中'], updatedAt: new Date().toISOString() });
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
      });
      db.close();
    }, ids[part]);
    await page.reload();
    await open();
    await content.waitFor();
    await page.waitForFunction(
      ({ selector, bodyTop }) => {
        const rect = document.querySelector(selector)?.getBoundingClientRect();
        return rect && Math.abs(rect.top - bodyTop) < 60;
      },
      {
        selector:
          (mobile ? '#sheet[open]' : 'dialog.card-detail[open]') + ' [data-reading-part="' + part + '"]',
        bodyTop,
      },
    );
    await scroll.evaluate((el) => (el.scrollTop = 0));
    await page.waitForTimeout(200);
    await close();
    await dialog.waitFor({ state: 'hidden' });
    await open();
    await dialog.locator('.daily-actions').waitFor();
    await page.waitForTimeout(200);
    const top = await scroll.evaluate((el) => el.scrollTop);
    assert(top < 12, part + ' unexpected scroll after reset: ' + top);
    await close();
    await dialog.waitFor({ state: 'hidden' });
  }
  console.log(
    'PASS Continue: memo, article, tag change, restart, return to top',
    mobile ? 'mobile' : 'desktop',
    page.viewportSize().width,
  );
}
