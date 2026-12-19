// 通信を遮断した一時プロファイルだけで、記事・添付の復元をトランザクションの途中で止める。
import assert from 'node:assert/strict';
import { seedMedia } from './media-library.mjs';

async function counts(page) {
  return page.evaluate(async () => {
    const read = (req) =>
      new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    const db = await read(indexedDB.open('truefav'));
    try {
      const tx = db.transaction(['posts', 'pending', 'meta']);
      const entries = (prefix) =>
        read(tx.objectStore('meta').count(IDBKeyRange.bound(prefix + ':', prefix + ':\uffff')));
      const values = await Promise.all([
        read(tx.objectStore('posts').count()),
        read(tx.objectStore('pending').count()),
        entries('article-body'),
        entries('article-index'),
        entries('article-version'),
      ]);
      return values;
    } finally {
      db.close();
    }
  });
}

async function failDuringBatch(page, nth) {
  await page.evaluate((n) => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'pending' && --n === 0) {
        IDBObjectStore.prototype.put = put;
        throw new DOMException('fixture', 'QuotaExceededError');
      }
      return put.apply(this, args);
    };
  }, nth);
}

// 大量の画像自体を試験ランナーへ転送せず、カードごとの画像と本文の内容を比較する。
async function fingerprints(page) {
  return page.evaluate(async () => {
    const read = (req) =>
      new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    const db = await read(indexedDB.open('truefav'));
    const results = [];
    try {
      let after;
      for (;;) {
        const tx = db.transaction(['posts', 'meta']);
        const rows = await read(tx.objectStore('posts').getAll(after, 16));
        if (!rows.length) break;
        after = IDBKeyRange.lowerBound(rows.at(-1).id, true);
        const meta = tx.objectStore('meta');
        const ids = rows.filter((r) => r.attachments);
        const entries = await Promise.all(
          ids.map(async (r) => {
            const [body, version] = await Promise.all([
              read(meta.get('article-body:' + r.id)),
              read(meta.get('article-version:' + r.id)),
            ]);
            if (!version?.digest || !body || r.attachments.images.length !== 2) throw Error('missing data');
            const bytes = new TextEncoder().encode(
              JSON.stringify([
                r.attachments.images.map((i) => [i.data, !!i.share]),
                r.attachments.cover,
                r.tags,
                r.memo,
                version.digest,
              ]),
            );
            return [r.id, Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))];
          }),
        );
        results.push(...entries);
      }
      return results;
    } finally {
      db.close();
    }
  });
}

export async function stressHandoff(context, ext, start, choose, site, cleanup = false) {
  const total = cleanup ? 128 : 1024;
  context.setDefaultTimeout(180000);
  const web = await context.newPage();
  await web.route(site + '/fixture', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Isolated handoff fixture</title>',
    }),
  );
  await web.goto(site + '/fixture');
  assert.equal(await web.title(), 'Isolated handoff fixture');
  await web.evaluate(() => {
    window.handoffMediaFixture = true;
  });
  const data = await seedMedia(web, total, total, true);
  const original = await fingerprints(web);
  assert.equal(original.length, total);
  const initial = await counts(ext);
  const expectAdded = async (n) => {
    const result = await counts(ext);
    assert.deepEqual(
      result,
      initial.map((num) => num + n),
    );
  };
  async function send() {
    const popup = await start(true, ext);
    await choose(popup, '#handoff-copy');
    await ext.locator('#handoff-confirm').waitFor();
    assert.ok(
      (await ext.locator('dialog[open]').innerText()).includes(
        '記事本文' + total.toLocaleString('ja') + '件',
      ),
    );
  }
  const time = Date.now();
  await send();
  await expectAdded(0);
  if (cleanup) {
    await ext.locator('#handoff-confirm').click();
    await ext.locator('dialog[open]').waitFor({ state: 'hidden' });
    await expectAdded(total);
    await ext.locator('#handoff-complete').waitFor();
    const usage = () =>
      web.evaluate(async () => (await navigator.storage.estimate()).usageDetails?.indexedDB);
    const before = await usage();
    const popup = await start(true, ext, '#handoff-release');
    await popup.locator('#cleanup-check').click();
    await popup.locator('#cleanup-confirm').waitFor();
    assert.match(await popup.locator('[role="status"]').innerText(), /カード128件と記事本文128件.*MB/);
    assert.deepEqual(await fingerprints(web), original);
    assert.deepEqual(await fingerprints(ext), original);
    await popup.locator('#cleanup-confirm').click();
    await popup.locator('#cleanup-done').waitFor();
    await choose(popup, '#cleanup-return');
    await expectAdded(total);
    assert.deepEqual(await fingerprints(ext), original);
    assert.deepEqual(await counts(web), [0, 0, 0, 0, 0]);
    console.log('Web IndexedDB', { before, after: await usage() });
    await web.close();
    return;
  }
  // 最初の書き込み直後にタブを閉じ、同じ拡張を開き直して再送する。
  const url = ext.url();
  const other = await context.newPage();
  await other.goto(url);
  await other.locator('.post-grid .note-card').first().waitFor();
  await ext.bringToFront();
  await ext.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'pending') {
        IDBObjectStore.prototype.put = put;
        this.transaction.addEventListener('complete', () => (window.firstCommit = true), { once: true });
      }
      return put.apply(this, args);
    };
  });
  await ext.locator('#handoff-confirm').click();
  await ext.waitForFunction(() => window.firstCommit);
  await ext.close();
  await other.locator('.post-grid .post-card:not(.note-card)').first().waitFor({ timeout: 10000 });
  await other.close();
  ext = await context.newPage();
  await ext.goto(url);
  await ext.locator('.post-grid .post-card').first().waitFor();
  const interrupted = (await counts(ext))[0] - initial[0];
  assert.ok(interrupted > 0 && interrupted < total);
  await expectAdded(interrupted);
  await send();
  await expectAdded(interrupted);
  const retry = ext.locator('#handoff-retry');
  const confirm = ext.locator('#handoff-confirm');
  const modal = ext.locator('dialog[open]');
  // 残りの35件目で容量不足。保存済みのまとまりだけ残し、同じコピーを再検査する。
  await failDuringBatch(ext, 35);
  await confirm.click();
  await retry.waitFor();
  const partial = (await counts(ext))[0] - initial[0];
  const added = partial - interrupted;
  assert.ok(added >= 29 && added <= 34);
  await expectAdded(partial);
  assert.ok((await modal.innerText()).includes('カード' + added + '件'));
  await ext.screenshot({ path: 'test-results/handoff-retry.png' });
  await retry.click();
  await confirm.waitFor();
  await expectAdded(partial);
  await confirm.click();
  await modal.waitFor({ state: 'hidden' });
  await expectAdded(total);
  const restored = await fingerprints(ext);
  assert.equal(restored.length, total);
  assert.ok(restored.every((value, i) => JSON.stringify(value) === JSON.stringify(original[i])));
  await ext.reload();
  await ext.locator('.post-grid .post-card').nth(59).waitFor();
  await expectAdded(total);
  assert.equal((await counts(web))[0], total + 3);
  console.log(
    'PASS media handoff',
    JSON.stringify({ total, ...data, interrupted, partial, ms: Date.now() - time }),
  );
  await web.close();
}
