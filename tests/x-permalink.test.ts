import assert from 'node:assert/strict';
import test from 'node:test';
import { xPermalinkHandle } from '../src/integrations/x/permalink';
import { authorFilter } from '../src/lib/author-filter';
import { createBookmark } from '../src/lib/bookmark';
import { projectRemote } from '../src/lib/mcp-remote-index';
import { authorProfile, postAuthor, recordedAuthor } from '../src/lib/post-details';
import { filterPosts } from '../src/lib/query';
import { searchReasons } from '../src/lib/search-reasons';

const url = 'https://x.com/Case_Name/status/123456789?s=20';

test('Xの投稿URLのうちユーザー名を含む正規のパスだけを使う', () => {
  for (const link of [
    url,
    'https://mobile.twitter.com/Case_Name/status/42/photo/1?ref=@other',
    'https://www.x.com/Case_Name/status/123/video/2#section',
    'http://twitter.com/Case_Name/status/123/',
  ])
    assert.equal(xPermalinkHandle(link), 'Case_Name');
  for (const link of [
    'https://x.com/i/status/42?u=Case_Name',
    'https://twitter.com/i/web/status/42',
    'https://x.com/Case_Name',
    'https://x.com/Case_Name/status/42abc',
    'https://x.com/sixteenlettersxx/status/42',
    'https://x.com/not-an-id/status/42',
    'https://x.com.example.org/Case_Name/status/42',
    'https://x.com@other.example/Case_Name/status/42',
    'https://example.org/?url=' + url,
  ])
    assert.equal(xPermalinkHandle(link), undefined, link);
});

test('既存のカードもそのまま表示・検索でき、外部共有する投稿者名は増えない', async () => {
  const card = Object.freeze(await createBookmark({ url, title: '', text: '' }));
  assert.equal(postAuthor(card), '@Case_Name');
  assert.equal(authorProfile(card), 'https://x.com/Case_Name');
  assert.deepEqual(authorFilter(card), { key: 'https://x.com/case_name', label: '@Case_Name' });
  assert.deepEqual(filterPosts([card], { text: '@case_name' }), [card]);
  assert.deepEqual(searchReasons(card, '@case_name'), ['author']);
  assert.equal(recordedAuthor(card), '');
  assert.equal(
    projectRemote(card, { all: true, tag: '', files: false, memos: false, allowed: [] })?.author,
    '',
  );
  const named = { ...card, authorOverride: '手入力' };
  assert.equal(postAuthor(named), '手入力');
  assert.deepEqual(filterPosts([named], { text: '@case_name' }), [named]);
  const cleared = { ...card, authorOverride: '' };
  assert.equal(postAuthor(cleared), '');
  assert.equal(authorFilter(cleared), undefined);
  assert.deepEqual(filterPosts([cleared], { text: '@case_name' }), []);
});
