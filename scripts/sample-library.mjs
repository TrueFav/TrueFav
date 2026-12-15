import { createHash } from 'node:crypto';

// 2件で1組。架空の投稿から保存済みのページを参照し、関連カードの計算も試す。
// 連番の保存日時に対し、データベースの読み出し順はID順になる。
export const sampleCounts = [10_000, 50_000, 100_000];

export function sampleRecord(i) {
  const time = new Date(1700000000000 + i * 1000).toISOString();
  const post = i % 2 !== 0;
  const common = {
    savedAt: time,
    updatedAt: time,
    postedAt: time,
    tags: [post ? 'x.com' : 'example.org', 'project' + (i % 80)],
    text: '記事の概要 Sample text about music and technology ' + i,
    memo: i % 10 === 0 ? 'お気に入り' : 'read later',
  };
  const url = 'https://example.org/article/' + (i - (i % 2));
  if (!post) {
    return {
      ...common,
      id: 'web-' + createHash('sha256').update(url).digest('hex'),
      url,
      kind: 'bookmark',
      title: '読書メモ ' + i,
    };
  }

  const id = String(1300000000000000 + i);
  return {
    ...common,
    id,
    url: 'https://x.com/demo/status/' + id,
    kind: 'post',
    media: [],
    links: [url],
    source: 'like',
    author: { name: 'Example', handle: 'demo' },
  };
}
