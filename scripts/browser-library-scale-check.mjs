// 実際の保存・検索・バックアップ処理を、ネットワークを遮断した2つのブラウザで確認する。
// node scripts/browser-library-scale-check.mjs 100000
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const size = Number(process.argv[2] ?? 1000);
assert(Number.isInteger(size) && size >= 10 && size <= 100_000);
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
      export { backupBlob, restoreBackup } from './src/lib/backup';
      export { listPosts } from './src/lib/repository';
      export { addMigrationCards } from './src/lib/repository-import';
      export { normalizePost } from './src/lib/validation';
      export { filterPosts } from './src/lib/query';`,
  },
  bundle: true,
  write: false,
  platform: 'browser',
  globalName: 'library',
  format: 'iife',
});
const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
async function device() {
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block' });
  await page.route('**/*', (route) =>
    route.request().url() === 'https://library.invalid/'
      ? route.fulfill({ contentType: 'text/html', body: '<input type="file">' })
      : route.abort(),
  );
  await page.goto('https://library.invalid/');
  await page.addScriptTag({ content: outputFiles[0].text });
  return page;
}
try {
  const sender = await device();
  const download = sender.waitForEvent('download', { timeout: 600000 });
  const stats = await sender.evaluate(async (size) => {
    const cards = [];
    const at = '2026-01-01T00:00:00.000Z';
    for (let start = 0; start < size; start += 1000) {
      const rows = Array.from({ length: Math.min(1000, size - start) }, async (_, j) => {
        const i = start + j;
        const url = 'https://notes.truefav.invalid/00000000-0000-4000-8000-' + String(i).padStart(12, '0');
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url));
        const id =
          'web-' + Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
        return library.normalizePost({
          id,
          kind: 'bookmark',
          title: '栞' + i,
          url,
          text: '',
          memo: '喫茶店の記録 ' + i,
          tags: ['港町'],
          savedAt: at,
          updatedAt: at,
        });
      });
      cards.push(...(await Promise.all(rows)));
    }
    // 実際の移行機能の上限内で分割する。データ作成と描画時間は計測対象外。
    const t0 = performance.now();
    let count = 0;
    for (let i = 0; i < size; i += 25000)
      count += (await library.addMigrationCards(cards.slice(i, i + 25000), false, () => {})).length;
    const t1 = performance.now();
    const saved = await library.listPosts();
    const t2 = performance.now();
    const found = library.filterPosts(saved, { text: '喫茶店 ' + (size - 1), tags: ['港町'] });
    const t3 = performance.now();
    const { file, stats } = await library.backupBlob();
    const t4 = performance.now();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = 'synthetic.jsonl';
    a.click();
    return {
      count,
      loaded: saved.length,
      found: found.length,
      backedUp: stats.count,
      bytes: file.size,
      saveMs: Math.round(t1 - t0),
      readMs: Math.round(t2 - t1),
      searchMs: Math.round(t3 - t2),
      backupMs: Math.round(t4 - t3),
    };
  }, size);
  console.log(JSON.stringify(stats));
  assert.equal(stats.count, size);
  assert.equal(stats.loaded, size);
  assert.equal(stats.found, 1);
  assert.equal(stats.backedUp, size);
  const receiver = await device();
  await receiver.locator('input').setInputFiles(await (await download).path());
  const result = await receiver.evaluate(async (size) => {
    const start = performance.now();
    const { imported } = await library.restoreBackup(document.querySelector('input').files[0]);
    const restoreMs = Math.round(performance.now() - start);
    const restored = await library.listPosts();
    const actual = new Set(restored.map((row) => row.url));
    const mismatches = restored.filter((row) => {
      const i = Number(row.url.slice(-12));
      return (
        !Number.isInteger(i) ||
        i < 0 ||
        i >= size ||
        row.title !== '栞' + i ||
        row.memo !== '喫茶店の記録 ' + i ||
        row.tags.join() !== '港町'
      );
    });
    return {
      imported,
      restoreMs,
      total: restored.length,
      distinct: actual.size,
      incorrect: mismatches.length,
    };
  }, size);
  console.log(JSON.stringify(result));
  assert.equal(result.imported, size);
  assert.equal(result.total, size);
  assert.equal(result.distinct, size);
  assert.equal(result.incorrect, 0);
  console.log('PASS');
} finally {
  await browser.close();
}
