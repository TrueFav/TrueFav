// Windowsのブラウザ試験とWSLのビルド環境を切り分けるため、実際の保存処理で作った本文を渡す。
import { mkdir, writeFile } from 'node:fs/promises';
import { prepareArticle } from '../src/lib/article-search.ts';

const templates = [];
for (let n = 0; n < 12; n++) {
  const phrases = [
    '川を渡る',
    '坂道を上る',
    '海が見えた',
    '駅から歩く',
    '小さな旅館',
    '木の橋',
    '山の向こう',
    '雨の日',
  ];
  let seed = n + 17;
  const line = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return phrases[seed >>> 29];
  };
  const text = Array.from({ length: 5000 }, line).join('。') + '水車小屋を訪ねた記録' + n;
  const { index, body, digest } = await prepareArticle('example', { text, truncated: false });
  if (typeof body === 'string') throw Error('圧縮済みの本文が必要です。');
  templates.push({ index: { ...index, bits: [...index.bits] }, body: [...body], digest });
}
await mkdir('test-results', { recursive: true });
await writeFile('test-results/media-articles.json', JSON.stringify(templates));
