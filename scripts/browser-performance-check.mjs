// 普段のプロファイルは使用せず、架空のサイトでビルド済みWeb版とIndexedDBを動かす。
import { withReadingData } from './scale-media.mjs';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { sampleCounts, sampleRecord } from './sample-library.mjs';

const root = resolve(process.argv[2] || 'web-dist');
const origin = 'https://bench.example';
const browser = await chromium.launch({ headless: true, executablePath: process.env.TRUEFAV_CHROME });
try {
  const context = await browser.newContext({
    locale: 'ja-JP',
    serviceWorkers: 'block',
    viewport: { width: 1366, height: 900 },
  });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || !/^\/(?:assets\/|icons\/)?[\w.-]+$/.test(url.pathname)) return route.abort();
    if (url.pathname === '/fixture')
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Trial</title>' });
    return route.fulfill({ path: resolve(root, url.pathname.slice(1)) });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(60000);
  console.log('Browser ' + browser.version());

  // 初回起動で本体にデータベースを準備させる。投入時間にはテスト用のデータ生成と転送が含まれるため計測しない。
  const library = origin + '/index.html';
  await page.goto(library);
  await page.locator('.empty-state').waitFor();
  // 件数を指定した場合も、最後の新規メモ作成と再読み込みまで試す。
  const counts = process.argv[3] ? [Number(process.argv[3])] : sampleCounts;
  assert(counts.every((n) => Number.isSafeInteger(n) && n >= 1000 && n <= 100000 && n % 10 === 0));
  let inserted = 0;
  for (const n of counts) {
    await page.goto(origin + '/fixture');
    while (inserted < n) {
      const rows = Array.from({ length: Math.min(n - inserted, 2000) }, (_, i) =>
        withReadingData(sampleRecord(inserted + i), inserted + i),
      );
      await page.evaluate(async (records) => {
        if (location.origin !== 'https://bench.example') throw new Error('試験用サイトに限ります。');
        const db = await new Promise((done, fail) => {
          const open = indexedDB.open('truefav');
          open.onsuccess = () => done(open.result);
          open.onerror = () => fail(open.error);
        });
        try {
          await new Promise((done, fail) => {
            const tx = db.transaction('posts', 'readwrite');
            const store = tx.objectStore('posts');
            for (const row of records) store.add(row);
            tx.oncomplete = () => done();
            tx.onabort = () => fail(tx.error);
          });
        } finally {
          db.close();
        }
      }, rows);
      inserted += rows.length;
    }

    await page.goto(library);
    await page.locator('.post-grid .post-card').nth(59).waitFor();
    const result = await page.evaluate(async (n) => {
      const paint = () =>
        new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const count = () =>
        Number(document.querySelector('.result-label strong')?.textContent.replace(/,/g, ''));
      const cards = () => document.querySelectorAll('.post-grid .post-card');
      const check = (expected, shown = Math.min(60, expected)) => {
        if (count() !== expected || cards().length !== shown)
          throw new Error('件数が一致しません ' + [expected, count(), shown, cards().length]);
      };
      await paint();
      const open = Math.round(performance.now());
      check(n);
      // 検索中は入力イベントから次の描画までを含む。外部サイトにはアクセスしない。
      const search = document.querySelector('input[type=search]');
      const measure = async (work) => {
        const start = performance.now();
        work();
        await paint();
        return Math.round(performance.now() - start);
      };
      async function find(text, hits) {
        const ms = await measure(() => {
          search.value = text;
          search.dispatchEvent(new Event('input', { bubbles: true }));
        });
        check(hits);
        return ms;
      }

      const cold = await find('sample', n);
      const warm = [];
      for (const [term, hits] of [
        ['music', n],
        ['technology', n],
        ['read later', n * 0.9],
        ['お気に入り', n / 10],
        ['sample -missing', n],
        ['sample music', n],
        ['記事', n],
        ['not-found', 0],
        ['お気に入り', n / 10],
      ]) {
        warm.push(await find(term, hits));
      }
      const median = [...warm].sort((a, b) => a - b)[4];
      await find('', n);

      const select = await measure(() => document.querySelector('.select-all').click());
      if (document.querySelectorAll('.post-card.selected').length !== 60)
        throw new Error('選択件数が不正です');
      const next = await measure(() => document.querySelector('.load-more-area button').click());
      check(n, 120);
      if (document.querySelectorAll('.post-card.selected').length !== 60)
        throw new Error('選択内容が変わりました');
      const sort = await measure(() => {
        const by = document.querySelector('.sort-wrap select');
        by.value = 'saved-asc';
        by.dispatchEvent(new Event('change', { bubbles: true }));
      });
      check(n);
      if (!cards()[0].textContent.includes('読書メモ 0')) throw new Error('並び順が不正です');
      return { n, open, cold, median, select, next, sort, warm };
    }, n);
    // 先頭から最後の描画済みカードまで、フレーム間隔を計測。
    result.scroll = await page.evaluate(async () => {
      const first = document.querySelector('.post-card');
      let scroller = first.parentElement;
      while (
        scroller &&
        !(
          scroller.scrollHeight > scroller.clientHeight &&
          /auto|scroll/.test(getComputedStyle(scroller).overflowY)
        )
      )
        scroller = scroller.parentElement;
      scroller ??= document.scrollingElement;
      const max = scroller.scrollHeight - scroller.clientHeight;
      if (max <= 0) throw Error('スクロール可能なカードがありません');
      const frames = [];
      let previous = await new Promise(requestAnimationFrame);
      for (let i = 1; i <= 40; i++) {
        scroller.scrollTop = (max * i) / 40;
        const time = await new Promise(requestAnimationFrame);
        frames.push(Math.round(time - previous));
        previous = time;
      }
      if (scroller.scrollTop < max - 1) throw Error('一覧をスクロールできません');
      scroller.scrollTop = 0;
      return { p95: frames.sort((a, b) => a - b)[37], max: frames.at(-1) };
    });
    {
      // タグを一つ変更し、直接の再表示と変更通知で全件を二重に読み出していないか調べる。
      await page.evaluate(() => {
        const read = IDBObjectStore.prototype.getAll;
        window.fullReads = 0;
        IDBObjectStore.prototype.getAll = function (...args) {
          // scanRecords は先頭のまとまりから読む。件数を制限した getAll も検出する。
          if (this.name === 'posts' && !args[0]) window.fullReads++;
          return read.apply(this, args);
        };
      });
      await page.locator('.post-card .add-tag').first().click();
      const tag = '確認済み' + n;
      result.tagSuggestions = await page.getByLabel('追加するタグ名').evaluate(async (input) => {
        const start = performance.now();
        input.value = 'project7';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        if (!document.querySelector('.tag-suggestions .tag-pill')?.textContent?.includes('project7'))
          throw Error('タグ候補が見つかりません');
        return Math.round(performance.now() - start);
      });
      await page.getByLabel('追加するタグ名').fill(tag);
      const start = performance.now();
      await page.getByRole('button', { name: '保存する', exact: true }).click();
      await page.locator('.post-card .tag-pill').filter({ hasText: tag }).waitFor();
      result.edit = Math.round(performance.now() - start);
      await page.waitForTimeout(350);
      result.fullReads = await page.evaluate(() => window.fullReads);
      // 旧版の比較時も計測結果を残せるよう、通常版の既定パスだけで読み出し回数を検査する。
      if (!process.argv[2]) assert.equal(result.fullReads, 0);
    }
    // 最後に新規メモを追加。保存を押して一覧に現れるまでを測り、再起動後も確認する。
    if (n === counts.at(-1)) {
      await page.locator('.sort-wrap select').selectOption('saved-desc');
      const memo = '新規メモの保存を確認';
      const note = page.locator('.post-grid .note-card').filter({ hasText: memo });
      await page.locator('.heading-actions .add-note').click();
      const area = page.locator('#note-form textarea[name=memo]');
      const draft = Array.from(
        { length: 100 },
        (_, i) => '## 読書ノート ' + i + '\n- [ ] 検索とタグ候補\n- **見出しの強調**',
      ).join('\n\n');
      await area.fill(draft);
      await page.locator('#note-form .markdown-preview strong').last().waitFor({ state: 'attached' });
      result.markdown = await area.evaluate(async (input) => {
        const start = performance.now();
        input.value += '\n\n**更新後の本文**';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const frame = () => new Promise(requestAnimationFrame);
        while (
          !document.querySelector('#note-form .markdown-preview')?.textContent?.includes('更新後の本文')
        ) {
          await frame();
          if (performance.now() - start > 5000) throw Error('プレビューが更新されません');
        }
        await frame();
        await frame();
        return Math.round(performance.now() - start);
      });
      await area.fill(memo);
      const start = performance.now();
      await page.locator('dialog[open]').getByRole('button', { name: '保存する', exact: true }).click();
      await note.waitFor();
      result.save = Math.round(performance.now() - start);
      await page.waitForTimeout(350);
      result.afterSaveReads = await page.evaluate(() => window.fullReads);
      if (!process.argv[2]) assert.equal(result.afterSaveReads, 0);
      await page.reload();
      await note.waitFor();
      assert.equal(
        (await page.locator('.result-label strong').textContent()).replace(/,/g, ''),
        String(n + 1),
      );
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify(result));
  }
} finally {
  await browser.close();
}
