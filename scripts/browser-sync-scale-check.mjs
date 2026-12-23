// 大量のカードをJSONLから復元し、実際の同期処理で模擬保存先への反映を確認する。
// 認証、rs.jsの通信・キャッシュはメモリ上の模擬実装。ブラウザからの外部通信は遮断する。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { sampleRecord } from './sample-library.mjs';

const origin = 'https://sync-bench.example';
const counts = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [50_000, 100_000];
assert(counts.every((n) => Number.isInteger(n) && n > 1 && n <= 100_000));

// 試験用に生成したカードをID順に出力。データ生成とブラウザへの転送は測定から外す。
function fixture(n) {
  const cards = Array.from({ length: n }, (_, i) => sampleRecord(i));
  cards.sort((a, b) => (a.id < b.id ? -1 : 1));
  let hash = '';
  const lines = [];
  const add = (item) => {
    const line = JSON.stringify(item) + '\n';
    hash = createHash('sha256').update(hash).update(line).digest('hex');
    lines.push(line);
  };
  add({ app: 'TrueFav', format: 'library', version: 1, exportedAt: new Date().toISOString() });
  for (const post of cards) add({ post });
  lines.push(JSON.stringify({ end: true, count: n, articles: 0, hash }) + '\n');
  return Buffer.from(lines.join(''));
}

// 本体の同期処理を試験用のページから直接呼び出す。配布物に計測用の入口を作らない。
const source = await readFile('src/lib/sync.ts', 'utf8');
const bundle = await build({
  stdin: {
    contents:
      source +
      '\nimport {restoreBackup} from "./backup"; import {updateMemo,countPending,listRecords} from "./repository"; window.bench = {SyncOwner,restoreBackup,updateMemo,countPending,listRecords};',
    resolveDir: resolve('src/lib'),
    loader: 'ts',
  },
  write: false,
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'chrome116',
});

async function measure(n) {
  const page = await browser.newPage({ locale: 'ja-JP', serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => console.log(message.text()));
  const data = fixture(n);
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url === origin + '/')
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><script src="/bench.js"></script>',
      });
    if (url === origin + '/bench.js')
      return route.fulfill({ contentType: 'text/javascript', body: bundle.outputFiles[0].text });
    if (url === origin + '/fixture')
      return route.fulfill({ contentType: 'application/octet-stream', body: data });
    errors.push(url);
    return route.abort();
  });
  try {
    await page.goto(origin + '/');
    assert.deepEqual(errors, []);
    const result = await page.evaluate(async (n) => {
      const { SyncOwner, restoreBackup, updateMemo, countPending, listRecords } = window.bench;
      const file = await (await fetch('/fixture')).blob();
      const start = performance.now();
      let confirmed;
      const stats = await restoreBackup(file, ({ count }) => {
        if (count !== n) throw Error('確認前のカード数が不一致');
        confirmed = performance.now();
        return true;
      });
      const restored = performance.now();
      if (stats.imported !== n || stats.skipped !== 0 || (await countPending()) !== n)
        throw Error('復元件数が不一致');
      const output = {
        n,
        bytes: file.size,
        check: Math.round(confirmed - start),
        restore: Math.round(restored - confirmed),
      };
      console.log('restore', JSON.stringify(output));

      const remote = new Map();
      const owner = new SyncOwner();
      let uploads = 0,
        reads = 0,
        verified = 0;
      owner.account.credentials = {
        provider: 'remotestorage',
        address: 'fixture@sync-bench.example',
        href: 'https://sync-bench.example/',
      };
      owner.transport.refreshCredentials = async () => {};
      owner.transport.completedCycle = async () => {};
      owner.transport.client = {
        async storeObject(type, path, value) {
          uploads++;
          remote.set(path, JSON.stringify(value));
        },
        async getListing(path) {
          return Object.fromEntries(Array.from(remote.keys(), (key) => [key.slice(path.length), {}]));
        },
        async getObject(path) {
          reads++;
          return JSON.parse(remote.get(path));
        },
      };
      owner.transport.rs = {
        remote: {
          async get(path) {
            if (path === '/truefav/articles/') return { statusCode: 404 };
            verified++;
            return { statusCode: 200, body: remote.get(path.slice('/truefav/'.length)) };
          },
        },
      };
      for (const phase of ['initial', 'unchanged', 'oneEdit']) {
        if (phase === 'oneEdit') await updateMemo('1300000000000001', '保存メモの追記');
        uploads = reads = verified = 0;
        const begin = performance.now();
        await owner.runSync();
        const ms = Math.round(performance.now() - begin);
        const expected = phase === 'initial' ? n : phase === 'unchanged' ? 0 : 1;
        if (
          remote.size !== n ||
          uploads !== expected ||
          verified !== expected ||
          reads !== (phase === 'oneEdit' ? n * 2 : n) ||
          (await countPending()) !== 0 ||
          owner.memoConflicts.size
        )
          throw Error('同期状態が不一致');
        output[phase] = { ms, uploads, reads, verified };
        console.log(phase, JSON.stringify(output[phase]));
      }
      const local = await listRecords();
      if (
        local.length !== n ||
        !local.every((card) => remote.get('posts/' + card.id + '.json') === JSON.stringify(card))
      )
        throw Error('同期後の一覧不一致');
      return output;
    }, n);
    assert.deepEqual(errors, []);
    console.log('PASS', JSON.stringify(result));
  } finally {
    await page.close();
  }
}
const browser = await chromium.launch({ executablePath: process.env.TRUEFAV_CHROME });
try {
  console.log('Chromium', browser.version());
  for (const n of counts) await measure(n);
} finally {
  await browser.close();
}
