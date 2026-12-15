import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {
  listPosts,
  listPending,
  markSynced,
  removePosts,
  saveBookmark,
  savePost,
  updateAnnotations,
} from '../src/lib/repository';
import { authorProfile, isSocialBookmark, postAuthor, postText } from '../src/lib/post-details';
import { createBookmark } from '../src/lib/bookmark';
import { exportCSV, exportJSON, parseImport } from '../src/lib/transfer';
import { filterPosts } from '../src/lib/query';
import { normalizePost } from '../src/lib/validation';
import type { Favorite, CapturedPost } from '../src/lib/types';

function checkCopies(item: Favorite, name: string, text: string) {
  for (const copy of [
    normalizePost(item),
    parseImport(exportJSON([item]), 'json').posts[0],
    parseImport(exportCSV([item]), 'csv').posts[0],
  ]) {
    assert.equal(postAuthor(copy), name);
    assert.equal(postText(copy), text);
    assert.equal(copy.textEdited, true);
  }
}

test('a pasted X permalink has post fields without turning an ordinary website or profile into a post', () => {
  for (const url of [
    'https://x.com/sky/status/321?s=20',
    'https://twitter.com/i/web/status/123',
    'https://x.com/i/status/456',
  ])
    assert.equal(isSocialBookmark({ url }), true);
  for (const url of [
    'https://x.com/sky',
    'https://example.com/sky/status/321',
    'https://x.com.example/sky/status/321',
    '',
  ])
    assert.equal(isSocialBookmark({ url }), false);
});

test('X edits retain the original handle and surviving abbreviated links, even on recapture', async () => {
  const link = 'https://sample.example/long/path',
    label = 'sample.example/…';
  const post: CapturedPost = {
    kind: 'post',
    id: '234000000019',
    url: 'https://x.com/test/status/234000000019',
    author: { name: '編集前', handle: 'test' },
    media: [],
    source: 'like',
    postedAt: null,
    links: [link],
    text: '元の本文 ' + label,
    textLinks: [{ start: 5, end: 5 + label.length, url: link }],
  };
  const saved = await savePost(post);
  const text = '@test ' + label;
  await updateAnnotations(saved.id, { authorOverride: '自分用の名前', text, memo: '控え' });
  const next = await savePost({ ...post, text: 'さらに長い別の文章'.repeat(10) });
  assert.equal(next.author.handle, 'test');
  assert.equal(authorProfile(next), 'https://x.com/test');
  assert.equal(next.memo, '控え');
  assert.equal(next.url, saved.url);
  assert.equal(next.textLinks?.[0].start, 6);
  assert.deepEqual(next.links, [link]);
  assert.deepEqual(filterPosts([next], { text: '自分用の名前 控え -編集前' }), [next]);
  checkCopies(next, '自分用の名前', text);
  await updateAnnotations(saved.id, { text: '', authorOverride: '' });
  const cleared = await savePost(post);
  assert.equal(cleared.textLinks, undefined);
  assert.deepEqual(cleared.links, []);
  checkCopies(cleared, '', '');
  await removePosts([saved.id]);
});

test('card profiles use the account in the saved permalink, never an edited display name', async () => {
  for (const [url, profile] of [
    ['https://mobile.twitter.com/person/status/123?ref=share', 'https://x.com/person'],
    ['https://bsky.app/profile/sky.example/post/01', 'https://bsky.app/profile/sky.example'],
    [
      'https://bsky.app/profile/did%3Aweb%3Atea.example/post/abc',
      'https://bsky.app/profile/did:web:tea.example',
    ],
    ['https://mastodon.social/@a@social.example/187', 'https://mastodon.social/@a@social.example'],
    ['https://www.instagram.com/sora.name/reel/ABC/', 'https://www.instagram.com/sora.name/'],
    ['https://www.tiktok.com/@name/video/123', 'https://www.tiktok.com/@name'],
    ['https://www.threads.net/@sample/post/xyz', 'https://www.threads.com/@sample'],
    ['https://www.facebook.com/foo.bar/posts/123', 'https://www.facebook.com/foo.bar'],
    ['https://www.reddit.com/user/abc/comments/abc1/', 'https://www.reddit.com/user/abc/'],
  ]) {
    const page = await createBookmark({ url, title: '', text: '', authorOverride: '表示名' });
    assert.equal(authorProfile(page), profile, url);
  }
  const art = await createBookmark({
    url: 'https://www.pixiv.net/artworks/471',
    title: '',
    text: '',
    pixiv: { author: '別名', authorId: '999' },
  });
  for (const copy of [art, normalizePost(art), parseImport(exportCSV([art]), 'csv').posts[0]])
    assert.equal(authorProfile(copy), 'https://www.pixiv.net/users/999');
});

test('only explicit, valid identifiers produce profile links', async () => {
  for (const url of [
    'https://x.com/i/status/321',
    'https://x.com/i/web/status/123',
    'https://x.com.attacker.example/user/status/321',
    'https://www.instagram.com/reel/Sunset/',
    'https://www.facebook.com/groups/100/posts/321',
    'https://www.reddit.com/r/news/comments/abc1/',
    'https://youtu.be/abcDEFG1234',
    'https://www.pixiv.net/artworks/31',
  ]) {
    assert.equal(
      authorProfile(await createBookmark({ url, title: '', text: '', authorOverride: '表示名' })),
      undefined,
      url,
    );
  }
  for (const [url, name, profile] of [
    ['https://www.instagram.com/reel/Sunset/', '@lake.book', 'https://www.instagram.com/lake.book/'],
    ['https://www.reddit.com/r/books/comments/abc1/', 'u/reader', 'https://www.reddit.com/user/reader/'],
    ['https://youtu.be/abcDEFG1234', '@piano', 'https://www.youtube.com/@piano'],
    ['https://www.instagram.com/reel/Sunset/', '@../wrong', undefined],
  ] as const)
    assert.equal(
      authorProfile(await createBookmark({ url, title: '', text: '', authorOverride: name })),
      profile,
    );
});

test('federated profiles stay on the saved server, even for remote accounts', async () => {
  const page = await createBookmark({ url: 'https://mk.example/notes/abc', title: '', text: '' });
  for (const [handle, path] of [
    ['person@mk.example', '/@person'],
    ['person@remote.example', '/@person@remote.example'],
    ['bad@evil.example/path', ''],
    ['not a handle', ''],
  ]) {
    const social = { network: 'misskey' as const, actions: [], author: { name: 'A', handle } };
    assert.equal(authorProfile({ ...page, social }), path ? 'https://mk.example' + path : undefined);
  }
  assert.equal(
    authorProfile({
      ...page,
      url: 'https://social.example/@mai/451',
      social: { network: 'mastodon', actions: ['like'] },
    }),
    'https://social.example/@mai',
  );
});

test('social name and body edits are searchable, synced, and protected from later API captures', async () => {
  const url = 'https://bsky.app/profile/sky.example/post/blue1';
  const source = { network: 'bluesky' as const, author: { name: '青空', handle: 'sky.example' } };
  const draft = { url, title: '', text: '山の写真' };
  const saved = await saveBookmark(draft, 'capture', undefined, 'like', source);
  assert.equal(postAuthor(saved), '青空');
  assert.equal(postText(saved), '山の写真');
  await markSynced(saved.id, saved.updatedAt);
  await updateAnnotations(saved.id, { authorOverride: '@小さな山', text: '夕焼け', tags: ['記録'] });
  const edited = (await listPending()).find((p) => p.id === saved.id)!;
  checkCopies(edited, '@小さな山', '夕焼け');
  assert.deepEqual(filterPosts([edited], { text: '小さな山 夕焼け @sky.example -青空' }), [edited]);
  const recaptured = await saveBookmark(draft, 'capture', undefined, 'bookmark', source);
  checkCopies(recaptured, '@小さな山', '夕焼け');
  assert.deepEqual(recaptured.tags, ['記録']);
  const cleared = await saveBookmark({ ...recaptured, text: '', authorOverride: '' }, 'edit');
  const result = await saveBookmark(draft, 'capture', undefined, 'like', source);
  assert.deepEqual(result, cleared);
  checkCopies(result, '', '');
  await removePosts([saved.id]);
});

test('handwritten captions work without a site byline and do not expose generated pixiv summaries', async () => {
  for (const [url, name] of [
    ['https://www.youtube.com/watch?v=abcDEFG1234', ''],
    ['https://www.pixiv.net/artworks/72822134', '版画家'],
    ['https://www.instagram.com/reel/Sunset01/', ''],
    ['https://www.tiktok.com/@lake/video/722122331122', '@lake'],
    ['https://www.threads.com/@river/post/abc123', '@river'],
    ['https://www.nicovideo.jp/watch/sm439178123', ''],
    ['https://seiga.nicovideo.jp/seiga/im19387524', ''],
    ['https://www.reddit.com/r/landscape/comments/xyz001/', ''],
  ]) {
    const pixiv = name === '版画家';
    const draft = {
      url,
      title: '',
      text: pixiv ? '自動説明' : '',
      pixiv: pixiv ? { author: name } : undefined,
    };
    const saved = await saveBookmark(draft, 'capture', undefined, 'like');
    assert.equal(postAuthor(saved), name);
    assert.equal(postText(saved), '');
    await assert.rejects(updateAnnotations(saved.id, { authorOverride: 'a'.repeat(301), text: '変更不可' }));
    await assert.rejects(updateAnnotations(saved.id, { text: 'a'.repeat(100001) }));
    assert.deepEqual(
      (await listPosts()).find((it) => it.id === saved.id),
      saved,
    );
    await updateAnnotations(saved.id, { authorOverride: '山田', text: '手入力の一節' });
    const next = await saveBookmark(draft, 'capture', undefined, 'bookmark');
    checkCopies(next, '山田', '手入力の一節');
    assert.deepEqual(filterPosts([next], { text: '山田 手入力 -自動説明' }), [next]);
    await removePosts([saved.id]);
  }
});
