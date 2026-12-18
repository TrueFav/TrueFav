// 一時的なブラウザの専用領域で、大きなJSONLの作成・破損・中断・復元を通して試す。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { origin, seedMedia } from './media-library.mjs';

const root = resolve(process.argv[2] || 'web-dist');
const total = 1024;
const url = origin + '/index.html';
// 復元前後の大きなファイルを同時に置くため、シークレットモードの容量制限を避ける。
// 空のパスを渡すと、Playwright は終了時に削除される専用プロファイルを作る。
const context = await chromium.launchPersistentContext('', {
  headless: true,
  executablePath: process.env.TRUEFAV_CHROME,
  locale: 'ja-JP',
  serviceWorkers: 'block',
});
try {
  await context.route('**/*', (route) => {
    const target = new URL(route.request().url());
    if (target.origin !== origin || !/^\/(?:assets\/|icons\/)?[\w.-]+$/.test(target.pathname))
      return route.abort();
    if (target.pathname === '/fixture')
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Test</title>' });
    return route.fulfill({ path: resolve(root, target.pathname.slice(1)) });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  let confirmations = 0;
  page.on('dialog', async (dialog) => {
    if (dialog.type() !== 'confirm' || !dialog.message().includes('同期とAI共有')) {
      errors.push(dialog.message());
      return dialog.dismiss();
    }
    confirmations++;
    await dialog.accept();
  });

  await page.addInitScript(() => {
    // 保存先と復元先でDB名を分ける。データを消したり利用者のファイルを選んだりしない。
    const restore = location.search === '?restore';
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name, ...args) => open(restore ? 'restore-' + name : name, ...args);
    window.showSaveFilePicker = async () => {
      const dir = await navigator.storage.getDirectory();
      return dir.getFileHandle(restore ? 'after.jsonl' : 'before.jsonl', { create: true });
    };
    const put = IDBObjectStore.prototype.put;
    window.writes = 0;
    IDBObjectStore.prototype.put = function (...args) {
      if (restore && this.name === 'pending' && ++window.writes === 35)
        throw new DOMException('試験中の容量不足', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  await seedMedia(page, total, total);
  const cdp = await context.newCDPSession(page);
  const result = { browser: context.browser().version(), total };
  async function measure(task) {
    await cdp.send('HeapProfiler.collectGarbage');
    let max = 0;
    let sampling = true;
    const sampler = (async () => {
      while (sampling) {
        const { usedSize } = await cdp.send('Runtime.getHeapUsage');
        max = Math.max(max, usedSize);
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    })();
    const start = Date.now();
    try {
      await task();
      return { ms: Date.now() - start, sampledHeapMiB: Math.round(max / 1048576) };
    } finally {
      sampling = false;
      await sampler;
    }
  }

  async function data() {
    await page.locator('.settings-button').click();
    await page.locator('#settings-tab-data').click();
  }
  const backup = page.getByRole('button', { name: '本文を含めてバックアップ', exact: true });
  const input = page.locator('.upload-area input');
  async function save() {
    await backup.click();
    await page.waitForFunction(() => document.querySelector('.upload-area input')?.disabled === false);
    const message = await page.locator('dialog[open] .import-result').allTextContents();
    assert.ok(
      message.some((text) => text.includes('件を書き出しました')),
      JSON.stringify(message),
    );
  }
  async function submit(damaged) {
    await input.evaluate(async (input, damaged) => {
      const dir = await navigator.storage.getDirectory();
      const file = await (await dir.getFileHandle('before.jsonl')).getFile();
      const data = new DataTransfer();
      data.items.add(damaged ? new File([file.slice(0, file.size - 16)], 'broken.jsonl') : file);
      input.files = data.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, damaged);
    await page.waitForFunction(() => {
      const input = document.querySelector('.upload-area input');
      return input && !input.disabled && !input.value;
    });
  }
  async function count() {
    return page.evaluate(async () => {
      const db = await new Promise((done, fail) => {
        const req = indexedDB.open('truefav');
        req.onsuccess = () => done(req.result);
        req.onerror = () => fail(req.error);
      });
      try {
        const tx = db.transaction(['posts', 'pending', 'meta']);
        const size = (name, prefix) =>
          new Promise((done, fail) => {
            const req = tx
              .objectStore(name)
              .count(prefix ? IDBKeyRange.bound(prefix, prefix + '\uffff') : undefined);
            req.onsuccess = () => done(req.result);
            req.onerror = () => fail(req.error);
          });
        return await Promise.all([
          size('posts'),
          size('pending'),
          size('meta', 'article-body:'),
          size('meta', 'article-index:'),
          size('meta', 'article-version:'),
        ]);
      } finally {
        db.close();
      }
    });
  }

  await page.goto(url);
  await page.locator('.post-card').nth(59).waitFor();
  await data();
  result.export = await measure(save);
  result.bytes = await page.evaluate(async () => {
    const dir = await navigator.storage.getDirectory();
    return (await (await dir.getFileHandle('before.jsonl')).getFile()).size;
  });
  assert.ok(result.bytes > 250_000_000);
  console.log('export', JSON.stringify(result));

  await page.goto(url + '?restore');
  await page.locator('.empty-state').waitFor();
  await data();
  result.corrupt = await measure(() => submit(true));
  assert.equal(confirmations, 0);
  assert.deepEqual(await count(), [0, 0, 0, 0, 0]);
  assert.match(await page.locator('dialog[open]').innerText(), /破損しているか/);
  console.log('PASS: incomplete final record rejected before writes');

  result.interrupt = await measure(() => submit(false));
  assert.equal(confirmations, 1);
  const partial = await count();
  assert.ok(partial[0] > 0 && partial[0] < 35);
  assert.deepEqual(partial, Array(5).fill(partial[0]));
  assert.match(await page.locator('dialog[open]').innerText(), /復元が途中で止まりました/);
  console.log('PASS: rollback after quota failure', partial);

  result.retry = await measure(() => submit(false));
  assert.equal(confirmations, 2);
  assert.deepEqual(await count(), Array(5).fill(total));
  await page.reload();
  await page.locator('.post-card').nth(59).waitFor();
  await data();
  await save();
  // 書き出し日時と末尾の検査値は変わるので、間の全カードを1MiBずつバイト比較する。
  const same = await page.evaluate(async () => {
    const dir = await navigator.storage.getDirectory();
    const content = async (name) => {
      const file = await (await dir.getFileHandle(name)).getFile();
      const first = new Uint8Array(await file.slice(0, 512).arrayBuffer()).indexOf(10);
      const last = new Uint8Array(await file.slice(-512, -1).arrayBuffer()).lastIndexOf(10);
      if (first < 0 || last < 0) throw Error('Missing metadata');
      return file.slice(first + 1, file.size - 512 + last + 1);
    };
    const a = await content('before.jsonl');
    const b = await content('after.jsonl');
    if (a.size !== b.size) return false;
    const size = 1024 * 1024;
    for (let i = 0; i < a.size; i += size) {
      const x = new Uint8Array(await a.slice(i, i + size).arrayBuffer());
      const y = new Uint8Array(await b.slice(i, i + size).arrayBuffer());
      for (let j = 0; j < x.length; j++) if (x[j] !== y[j]) return false;
    }
    return true;
  });
  assert.equal(same, true);
  assert.deepEqual(errors, []);
  console.log('PASS: matching library after reload', JSON.stringify(result));
} finally {
  await context.close();
}
