import { canvasWebP } from '../src/lib/canvas-webp.ts';
// 大容量の一覧とバックアップで同じ試験データを使う。実際の保存領域には接続しない。
import { readFile } from 'node:fs/promises';
import { sampleRecord } from './sample-library.mjs';

export const origin = 'https://media-bench.example';

export async function seedMedia(page, total, withImages, handoffFixture = false) {
  const articles = JSON.parse(await readFile('test-results/media-articles.json', 'utf8'));
  // 引き継ぎ試験では、通信を遮断した一時プロファイルのページにだけ専用の印を付ける。
  if (!handoffFixture) await page.goto(origin + '/fixture');
  const rows = Array.from({ length: total }, (_, i) => {
    const row = sampleRecord(i * 2);
    row.tags = ['example.org', i % 5 === 0 ? '散歩' : '遠出'];
    return row;
  });

  // 架空のカードを旧版と同じ形式で格納する。画像は毎回同じ乱数列から作る。
  const raw = await page.evaluate(() => {
    if (
      location.origin !== 'https://media-bench.example' &&
      !(
        location.href === 'https://truefav.github.io/fixture' &&
        document.title === 'Isolated handoff fixture' &&
        window.handoffMediaFixture === true
      )
    )
      throw Error('試験用の保存領域に限ります。');
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 300;
    const ctx = canvas.getContext('2d');
    const frame = ctx.createImageData(canvas.width, canvas.height);
    const images = [];
    let seed = 11;
    for (let n = 0; n < 12; n++) {
      for (let i = 0; i < frame.data.length; i += 4) {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        frame.data[i] = seed >>> 24;
        frame.data[i + 1] = (seed >>> 16) & 255;
        frame.data[i + 2] = (seed >>> 8) & 255;
        frame.data[i + 3] = 255;
      }
      ctx.putImageData(frame, 0, 0);
      const src = canvas.toDataURL('image/webp', 0.68);
      if (!src.startsWith('data:image/webp;base64,')) throw Error('WebP required');
      images.push(src.split(',')[1]);
    }
    return images;
  });
  // 実際の手動添付と同じようにブラウザが追加した色プロファイルを取り除く。
  const images = raw.map((value) => Buffer.from(canvasWebP(Buffer.from(value, 'base64'))).toString('base64'));
  return page.evaluate(
    async ({ rows, articles, withImages, images }) => {
      if (
        location.origin !== 'https://media-bench.example' &&
        !(
          location.href === 'https://truefav.github.io/fixture' &&
          document.title === 'Isolated handoff fixture' &&
          window.handoffMediaFixture === true
        )
      )
        throw Error('試験用の保存領域に限ります。');
      for (const a of articles) {
        a.index.bits = new Uint32Array(a.index.bits);
        a.body = new Uint8Array(a.body);
      }
      const db = await new Promise((done, fail) => {
        const open = indexedDB.open('truefav');
        open.onsuccess = () => done(open.result);
        open.onerror = () => fail(open.error);
      });
      let bytes = 0,
        chars = 0;
      try {
        for (let start = 0; start < rows.length; start += 50) {
          await new Promise((done, fail) => {
            const tx = db.transaction(['posts', 'meta'], 'readwrite');
            tx.oncomplete = done;
            tx.onabort = () => fail(tx.error);
            const meta = tx.objectStore('meta');
            for (let i = start; i < Math.min(rows.length, start + 50); i++) {
              const row = rows[i];
              if (i >= rows.length - withImages) {
                const pair = [{ data: images[i % 12], share: true }, { data: images[(i + 1) % 12] }];
                row.attachments = { images: pair, cover: 1 };
                bytes += pair[0].data.length + pair[1].data.length;
              }
              const { index, body, digest } = articles[i % articles.length];
              chars += index.length;
              const id = row.id;
              tx.objectStore('posts').add(row);
              meta.put({ ...index, id }, 'article-index:' + id);
              meta.put(body, 'article-body:' + id);
              meta.put({ id, digest, updatedAt: row.updatedAt }, 'article-version:' + id);
            }
          });
        }
      } finally {
        db.close();
      }
      return { chars, bytes };
    },
    { rows, articles, withImages, images },
  );
}
