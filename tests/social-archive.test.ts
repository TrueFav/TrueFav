import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { readBackupSnapshot, writeBackup, restoreBackup } from '../src/lib/backup';
import { createBookmark } from '../src/lib/bookmark';
import { normalizePost } from '../src/lib/validation';
import { bookmarkSearchText } from '../src/lib/query';
import { networkForOrigin, socialLabel, socialSource } from '../src/lib/social';
import { exportCSV, exportJSON, parseImport } from '../src/lib/transfer';
import { listPosts, mergeRemote, removePosts, updateAnnotations } from '../src/lib/repository';
import { createHash } from 'node:crypto';

const url = 'https://archive.example/post/345';
const social = {
  network: 'old-blog',
  actions: ['like', 'bookmark'],
  author: { name: '川辺の人', handle: 'river' },
};

// 現在の書き出し処理を通さず、過去の利用者が手元に持つJSONLを再現する。
function oldBackup(post: unknown) {
  const header = { app: 'TrueFav', format: 'library', version: 1, exportedAt: '2026-04-01T00:00:00.000Z' };
  const lines = [JSON.stringify(header), JSON.stringify({ post })];
  let hash = '';
  for (const line of lines)
    hash = createHash('sha256')
      .update(hash + line + '\n')
      .digest('hex');
  return new Blob([[...lines, JSON.stringify({ end: true, count: 1, articles: 0, hash })].join('\n') + '\n']);
}

test('連携が存在しないサイトの投稿を復元して検索・編集・再出力できる', async (t) => {
  const page = await createBookmark({ url, title: '景色', text: '夕日', memo: '旅の資料' });
  const { id } = page;
  const card = normalizePost({ ...page, social });
  assert.ok(card.kind === 'bookmark' && card.social);
  assert.deepEqual(card.social, social);
  assert.match(socialLabel(card.social), /old-blog/);
  assert.match(bookmarkSearchText(card), /川辺の人 @river/);
  assert.equal(networkForOrigin(new URL(url).origin), undefined);
  assert.equal(socialSource(url, social.actions, social), undefined);

  for (const [format, encode] of [
    ['json', exportJSON],
    ['csv', exportCSV],
  ] as const) {
    assert.deepEqual(parseImport(encode([card]), format).posts, [card]);
  }

  t.after(() => removePosts([id]));
  const file = oldBackup({ ...page, social });
  assert.equal((await restoreBackup(file))?.imported, 1);
  await updateAnnotations(id, { memo: '手動で編集' });
  const saved = (await listPosts()).find((item) => item.id === id);
  assert.ok(saved?.kind === 'bookmark');
  assert.deepEqual(saved.social, social);
  assert.equal(saved.memo, '手動で編集');

  const chunks: Blob[] = [];
  await writeBackup(
    async (part) => {
      chunks.push(part);
    },
    undefined,
    undefined,
    {
      articles: false,
      project: (item) => (item.id === id ? item : undefined),
    },
  );
  const second = new Blob(chunks);
  const [snapshot] = await readBackupSnapshot(second, () => true, false);
  assert.deepEqual(snapshot.post, saved);
  const newer = { ...saved, updatedAt: new Date(Date.parse(saved.updatedAt) + 1000).toISOString() };
  assert.equal(await mergeRemote(newer), true);
  assert.deepEqual(
    (await listPosts()).find((p) => p.id === id),
    newer,
  );
});

test('未登録のサイト名を使って既知のURL検証を省略できない。未知の項目も引き継がない', async () => {
  const page = await createBookmark({ url, title: '資料', text: '' });
  function read(network: unknown, href = url) {
    const card = normalizePost({
      ...page,
      url: href,
      social: {
        ...social,
        network,
        actions: ['like', 'foo', 'like'],
        script: 'bad',
        author: { name: '人', handle: 'a/b' },
      },
    });
    assert.equal(card.kind, 'bookmark');
    return card.social;
  }
  for (const network of [
    'x',
    'tiktok',
    '__proto__',
    'constructor',
    '<script>',
    'old blog',
    {},
    'z'.repeat(100),
  ]) {
    assert.equal(read(network), undefined);
  }
  for (const href of [
    'https://www.tiktok.com/bad',
    'https://x.com/someone',
    'https://mobile.twitter.com/bad',
    'https://www.x.com/bad',
    'https://bsky.app:4433/bad',
    'http://archive.example/post/345',
    'https://www.instagram.com/feed/',
  ]) {
    assert.equal(read('old-blog', href), undefined);
  }
  assert.deepEqual(read('old-blog'), { network: 'old-blog', actions: ['like'] });
});
