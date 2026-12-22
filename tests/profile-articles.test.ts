import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gzipSync, gunzipSync } from 'node:zlib';
import { articleDigest, unpack } from '../src/lib/article-search';
import { hasUnsentArticles, profileArticles, receiveArticles } from '../src/lib/profile-articles';
import {
  articleSnapshot,
  listRecords,
  readArticleBodies,
  removePosts,
  saveBookmark,
  saveNote,
  subscribe,
} from '../src/lib/repository';

const draft = (path: string) => ({
  url: 'https://profile.example/' + path,
  title: '保存した記事',
  text: '概要',
});
const alive = () => {};
async function row(id: string, text: string, updatedAt = '2090-01-01T00:00:00.000Z') {
  return {
    id,
    format: 1 as const,
    updatedAt,
    digest: await articleDigest(text, false),
    truncated: false,
    gzip: gzipSync(text).toString('base64'),
  };
}

test('追加プロファイルは記事と削除記録だけを送り、索引・単独メモ・ファイルは送らない', async (t) => {
  const text = '本文の圧縮と展開。'.repeat(500);
  const article = await saveBookmark(draft('send'), 'capture', { text, truncated: true });
  const empty = await saveBookmark(draft('empty'));
  const note = await saveNote({ memo: 'メモ本文' });
  const file = await saveBookmark(
    { ...draft('file'), url: 'https://drive.google.com/file/d/abc/view' },
    'capture',
    { text: 'ファイルの例', truncated: false },
  );
  const posts = [article, empty, note, file];
  t.after(() => removePosts(posts.map((post) => post.id)));
  const sent = await profileArticles(posts);
  assert.equal(sent.length, 1);
  assert.deepEqual(Object.keys(sent[0]).sort(), ['digest', 'format', 'gzip', 'id', 'truncated', 'updatedAt']);
  assert.equal(sent[0].id, article.id);
  assert.equal(sent[0].truncated, true);
  assert.equal(gunzipSync(Buffer.from(sent[0].gzip!, 'base64')).toString(), text);
  assert.equal(hasUnsentArticles(sent, [await row(empty.id, '別の本文')]), true);
  assert.equal(hasUnsentArticles(sent, JSON.parse(JSON.stringify(sent))), false);
  await saveBookmark(draft('send'), 'capture', null);
  const [deleted] = await profileArticles(posts);
  assert.equal(deleted.digest, null);
  assert.equal('gzip' in deleted, false);
  assert.equal(hasUnsentArticles([deleted], sent), true);
  await receiveArticles([await row(note.id, '無関係'), await row(file.id, '無関係')], posts, alive);
  assert.equal((await readArticleBodies([note.id]))[0], undefined);
  assert.equal(await unpack((await readArticleBodies([file.id]))[0]!), 'ファイルの例');
});

test('別端末の本文を検証し、同時刻は削除を優先して古い版で上書きしない', async (t) => {
  const post = await saveBookmark(draft('receive'));
  t.after(() => removePosts([post.id]));
  const newer = await row(post.id, '新しい版');
  const older = await row(post.id, '古い版', '2089-01-01T00:00:00.000Z');
  let changes = 0;
  t.after(subscribe(() => changes++));
  const receive = (rows: unknown[]) => receiveArticles(rows, [post], alive);
  await receive([newer, older]);
  assert.equal(await unpack((await readArticleBodies([post.id]))[0]!), '新しい版');
  await receive([older, newer]);
  assert.equal(changes, 1);
  const removed = { id: post.id, format: 1, updatedAt: newer.updatedAt, digest: null };
  await receive([newer, removed, older]);
  assert.equal((await readArticleBodies([post.id]))[0], undefined);
  assert.equal(changes, 2);
  await receive([older, newer]);
  assert.equal(changes, 2);
  assert.deepEqual(await profileArticles([post]), [removed]);
});

test('不正な本文・ロック後の反映を拒否し、削除済みカードに古い本文を復活させない', async () => {
  const post = await saveBookmark(draft('protected'), 'capture', {
    text: 'この端末の本文',
    truncated: false,
  });
  const incoming = await row(post.id, '別端末の本文');
  const before = (await articleSnapshot()).get(post.id);
  for (const bad of [
    null,
    { ...incoming, id: undefined },
    { ...incoming, gzip: gzipSync('別の値').toString('base64') },
    { ...incoming, gzip: gzipSync('長'.repeat(100000)).toString('base64') },
  ])
    await assert.rejects(receiveArticles([incoming, bad], [post], alive));
  let checks = 0;
  await assert.rejects(
    receiveArticles([incoming], [post], () => {
      if (++checks === 3) throw new Error('locked');
    }),
    /locked/,
  );
  assert.deepEqual((await articleSnapshot()).get(post.id), before);
  await removePosts([post.id]);
  const deleted = (await listRecords()).find((item) => item.id === post.id)!;
  await receiveArticles([incoming], [deleted], alive);
  assert.equal((await readArticleBodies([post.id]))[0], undefined);
  const tombstones = await profileArticles([deleted]);
  assert.equal(tombstones[0].digest, null);
  assert.equal(hasUnsentArticles(tombstones, [], [deleted]), false);
  assert.equal(hasUnsentArticles(tombstones, [incoming], [deleted]), true);
});
