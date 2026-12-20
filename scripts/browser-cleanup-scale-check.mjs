// node --import tsx scripts/prepare-media.mjs
// node --import tsx scripts/browser-cleanup-scale-check.mjs [2000|20000] [--image-heavy]
// ストアの公開鍵を設定した手元のビルドを使用。件数ごとに新しい一時プロファイルを作る。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { noteUrl } from '../src/lib/note-url.ts';
import { launchFixture } from './extension-fixture.mjs';
import { seedMedia } from './media-library.mjs';
import { sampleRecord } from './sample-library.mjs';

const site = 'https://truefav.github.io';
const id = 'fccbmenenimjnpoimmbdpjmdbelmikeo';
const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const imageHeavy = process.argv.includes('--image-heavy');
const requested = process.argv.slice(2).filter((arg) => arg !== '--image-heavy');
const sizes = requested.length ? requested.map(Number) : [2000, 20000];
const home = (await readFile(resolve(root, 'index.html'), 'utf8')).replace(/<link rel="manifest"[^>]*>/, '');

function row(i, notes) {
  const card = sampleRecord(i * 2);
  if (!notes) return card;
  const url = noteUrl('00000000-0000-4000-8000-' + String(i).padStart(12, '0'));
  return {
    kind: 'bookmark',
    id: 'web-' + createHash('sha256').update(url).digest('hex'),
    url,
    title: '試験メモ ' + i,
    text: '',
    memo: '撮影記録 ' + i + '。夕日と湖畔の風景。'.repeat((i % 20) + 1),
    tags: ['記録', '湖畔'],
    savedAt: card.savedAt,
    updatedAt: card.updatedAt,
  };
}

async function seed(web, total, articles, images) {
  await web.evaluate(() => {
    window.handoffMediaFixture = true;
  });
  const media = await seedMedia(web, articles, images / 2, true);
  for (let i = articles; i < total; i += 500) {
    const rows = Array.from({ length: Math.min(500, total - i) }, (_, n) =>
      row(i + n, i + n < articles + total / 10),
    );
    await web.evaluate(
      async ({ rows, articles }) => {
        if (location.href !== 'https://truefav.github.io/fixture' || !window.handoffMediaFixture)
          throw Error('試験用の保存領域に限ります。');
        const open = indexedDB.open('truefav');
        const db = await new Promise((resolve, reject) => {
          open.onsuccess = () => resolve(open.result);
          open.onerror = () => reject(open.error);
        });
        try {
          await new Promise((resolve, reject) => {
            const tx = db.transaction(['posts', 'pending'], 'readwrite');
            tx.oncomplete = resolve;
            tx.onabort = () => reject(tx.error);
            const posts = tx.objectStore('posts');
            const add = ({ id, updatedAt }) => tx.objectStore('pending').add({ id, updatedAt });
            if (articles) {
              const saved = posts.getAll();
              saved.onsuccess = () => saved.result.forEach(add);
            }
            for (const entry of rows) {
              posts.add(entry);
              add(entry);
            }
          });
        } finally {
          db.close();
        }
      },
      { rows, articles: i === articles },
    );
  }
  return media;
}

// カード・添付画像・送信待ち・展開後の本文・索引・版を全件照合する。
// 画像や本文を試験ランナーへ転送せず、まとまりごとの照合値だけを残す。
async function snapshot(page) {
  return page.evaluate(async () => {
    const read = (req) =>
      new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    const db = await read(indexedDB.open('truefav'));
    try {
      const encoder = new TextEncoder();
      const counts = {};
      let notes = 0,
        images = 0,
        digest = [];
      const canonical = (_, value) =>
        value && Object.getPrototypeOf(value) === Object.prototype
          ? Object.fromEntries(
              Object.keys(value)
                .sort()
                .map((key) => [key, value[key]]),
            )
          : value;
      for (const name of ['posts', 'pending', 'article-body:', 'article-index:', 'article-version:']) {
        const prefix = name.endsWith(':') ? name : '';
        const store = prefix ? 'meta' : name;
        const limit = prefix ? 16 : store === 'posts' ? 32 : 256;
        counts[name] = 0;
        let after;
        for (;;) {
          const range = prefix
            ? IDBKeyRange.bound(after ?? prefix, prefix + '\uffff', !!after)
            : after && IDBKeyRange.lowerBound(after, true);
          const data = db.transaction(store).objectStore(store);
          const [keys, values] = await Promise.all([
            read(data.getAllKeys(range, limit)),
            read(data.getAll(range, limit)),
          ]);
          if (!keys.length) break;
          counts[name] += keys.length;
          for (const [i, value] of values.entries()) {
            if (store === 'posts') {
              if (value.url.startsWith('https://notes.truefav.invalid/')) notes++;
              images += value.attachments?.images.length ?? 0;
            } else if (prefix === 'article-body:' && typeof value !== 'string') {
              const decoded = new Blob([value]).stream().pipeThrough(new DecompressionStream('gzip'));
              values[i] = await new Response(decoded).text();
            } else if (prefix === 'article-index:') {
              delete value.bytes; // gzipの圧縮率は作成環境によって異なる。
              value.bits = Array.from(value.bits);
            }
          }
          const bytes = encoder.encode(JSON.stringify([digest, name, keys, values], canonical));
          digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
          if (keys.length < limit) break;
          after = keys.at(-1);
        }
      }
      return { counts, notes, images, digest };
    } finally {
      db.close();
    }
  });
}

// 2タブのV8ヒープ使用量を約100msごとに取得。ブラウザ全体のメモリ使用量は含めない。
async function measure(sessions, popup, button, result) {
  let samples = 0,
    peak = 0;
  const sample = async () => {
    const heaps = await Promise.all(sessions.map((session) => session.send('Runtime.getHeapUsage')));
    const bytes = heaps.reduce((sum, item) => sum + item.usedSize, 0);
    peak = Math.max(peak, bytes);
    samples++;
    return bytes;
  };
  const before = await sample();
  const start = performance.now();
  let running = true;
  const polling = (async () => {
    while (running) {
      await delay(100);
      if (running) await sample();
    }
  })();
  try {
    await popup.locator(button).click();
    await popup.locator(result + ', #cleanup-blocked').waitFor();
    const ms = Math.round(performance.now() - start);
    if (await popup.locator('#cleanup-blocked').count())
      throw Error(button + ' ' + ms + 'ms ' + (await popup.locator('#cleanup-blocked').innerText()));
    await sample();
    const mib = (bytes) => Math.round(bytes / 104857.6) / 10;
    return { ms, beforeHeapMiB: mib(before), sampledPeakHeapMiB: mib(peak), samples };
  } finally {
    running = false;
    await polling;
  }
}

async function check(total) {
  assert.ok([2000, 20000].includes(total));
  const started = performance.now();
  const step = (label) => console.log(Math.round(performance.now() - started) + 'ms', label);
  const articles = imageHeavy ? total / 20 : total / 100;
  const images = imageHeavy ? articles * 2 : total / 200;
  const context = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), {
    width: 1366,
    height: 900,
  });
  try {
    const errors = [];
    await context.setOffline(true);
    context.setDefaultTimeout(30000);
    context.on('weberror', (event) => errors.push(event.error().message));
    await context.route(/^https?:/, (route) => {
      const req = route.request();
      const { origin, pathname } = new URL(req.url());
      if (origin === site && req.method() === 'GET') {
        if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: home });
        if (pathname === '/fixture')
          return route.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><title>Isolated handoff fixture</title>',
          });
        if (/^\/(?:handoff\.html|(?:assets|icons)\/[\w-]+\.(?:js|css|png))$/.test(pathname))
          return route.fulfill({ path: resolve(root, pathname.slice(1)) });
      }
      errors.push('想定外の通信 ' + req.method() + ' ' + origin);
      return route.abort();
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    assert.equal(new URL(worker.url()).host, id);
    const web = await context.newPage();
    // 起動先の選択は別のテストで検査する。ここは拡張の起動時間に左右されずWeb版を開く。
    await web.goto(site + '/?fixture=scale');
    await web.locator('.empty-state').waitFor();
    step('web ready');
    await web.goto(site + '/fixture');
    const empty = await snapshot(web);
    assert.equal(empty.counts.posts, 0);
    const media = await seed(web, total, articles, images);
    step('seeded');
    const source = await snapshot(web);
    step('verified source');
    assert.deepEqual(Object.values(source.counts), [total, total, articles, articles, articles]);
    assert.equal(source.notes, total / 10);
    assert.equal(source.images, images);
    const ext = await context.newPage();
    await ext.goto(new URL('index.html', worker.url()).href);
    await ext.locator('.empty-state').waitFor();
    const open = async (selector) => {
      const [popup] = await Promise.all([ext.waitForEvent('popup'), ext.locator(selector).click()]);
      assert.equal(popup.url(), site + '/handoff.html');
      return popup;
    };
    const transfer = await open('#handoff-open');
    context.setDefaultTimeout(imageHeavy ? 420000 : 150000);
    await Promise.all([transfer.waitForEvent('close'), transfer.locator('#handoff-copy').click()]);
    step('copied');
    const confirm = ext.locator('#handoff-confirm');
    await confirm.waitFor();
    await confirm.click();
    const importStarted = performance.now();
    step('confirmed');
    const status = async () =>
      (await ext.locator('.handoff-dialog[open] [role=status]').allTextContents()).join(' ').slice(0, 200);
    const watch = setInterval(
      () =>
        void status()
          .then(step)
          .catch(() => {}),
      5000,
    );
    try {
      await ext.locator('#handoff-complete, #handoff-retry').waitFor();
      if (await ext.locator('#handoff-retry').count()) throw Error(await status());
    } catch (error) {
      console.error(await status(), errors);
      throw error;
    } finally {
      clearInterval(watch);
    }
    const importMs = Math.round(performance.now() - importStarted);
    step('imported');
    assert.deepEqual(await snapshot(ext), source, '取り込んだ内容の不一致');
    await ext.locator('.settings-button').click();
    await ext.locator('#settings-tab-storage').click();
    const popup = await open('dialog[open] #handoff-release');
    await popup.locator('#cleanup-check').waitFor();
    const sessions = await Promise.all([ext, popup].map((tab) => context.newCDPSession(tab)));
    const compare = await measure(sessions, popup, '#cleanup-check', '#cleanup-confirm:enabled');
    step('compared');
    const summary = await popup.locator('.handoff-card [role=status]').innerText();
    assert.ok(
      summary.includes(
        'カード' + total.toLocaleString('ja') + '件と記事本文' + articles.toLocaleString('ja') + '件',
      ),
      summary,
    );
    assert.deepEqual(await snapshot(web), source, '削除確定前にWeb版が変化した');
    const remove = await measure(sessions, popup, '#cleanup-confirm', '#cleanup-done');
    await Promise.all([popup.waitForEvent('close'), popup.locator('#cleanup-return').click()]);
    assert.deepEqual(await snapshot(web), empty, 'Web版に削除対象が残った');
    assert.equal(await web.evaluate(() => localStorage.getItem('truefav:preferred-library')), 'extension');
    assert.deepEqual(await snapshot(ext), source, '削除確定後に拡張版が変化した');
    assert.deepEqual(errors, []);
    console.log(
      'PASS',
      JSON.stringify({
        browser: context.browser().version(),
        total,
        notes: source.notes,
        articles,
        images,
        base64MiB: Math.round(media.bytes / 104857.6) / 10,
        importMs,
        compare,
        remove,
      }),
    );
  } finally {
    await context.close();
  }
}

for (const total of sizes) await check(total);
