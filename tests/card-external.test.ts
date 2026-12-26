import assert from 'node:assert/strict';
import test from 'node:test';
import { externalCardUrl, shareableCardLink, singleBodyLink } from '../src/lib/card-external';
import { noteUrl } from '../src/lib/note-url';
import type { Bookmark, Post } from '../src/lib/types';

const body = 'https://example.org/read?a=1&b=2#part';
const original = 'https://x.com/example/status/31415';
const post: Post = {
  id: '31415',
  url: original,
  kind: 'post',
  text: '  ' + body + '\n',
  author: { name: '', handle: 'example' },
  source: 'like',
  postedAt: null,
  links: [body],
  media: [],
  tags: ['private'],
  memo: '自分だけのメモ',
  savedAt: '',
  updatedAt: '',
};
const note: Bookmark = {
  kind: 'bookmark',
  id: 'memo',
  title: '',
  text: '',
  memo: body,
  tags: [],
  url: noteUrl('87654321-0000-4000-8000-000000000000'),
  savedAt: '',
  updatedAt: '',
};

test('本文を開く操作と元の投稿・ページのURLだけをコピーする操作を区別する', () => {
  assert.equal(singleBodyLink(post), body);
  assert.equal(shareableCardLink(post), original);
  const page = { ...note, url: 'http://example.com/path', text: body };
  assert.equal(singleBodyLink(page), body);
  assert.equal(shareableCardLink(page), page.url);
  const shortened = { ...post, text: 'example…', textLinks: [{ start: 0, end: 8, url: body }] };
  assert.equal(singleBodyLink(shortened), body);
  assert.equal(singleBodyLink({ ...shortened, text: 'example… ほか' }), undefined);
  assert.equal(shareableCardLink({ ...post, deletedAt: 'deleted' }), undefined);
});

test('単独メモの本文がURLだけの場合は、内部キーを含めずURLをコピーできる', () => {
  assert.equal(singleBodyLink(note), body);
  assert.equal(shareableCardLink(note), body);
  assert.equal(shareableCardLink({ ...note, memo: ' <' + body + '>\n' }), body);
  for (const memo of [
    '説明 ' + body,
    body + ' 続き',
    body + '\n' + body,
    body + '、' + body,
    body + '…',
    '[[' + body + ']]',
    '[[別のメモ]]',
    '`' + body + '`',
  ]) {
    assert.equal(shareableCardLink({ ...note, memo }), undefined);
  }
});

test('資格情報・内部キー・ファイルの共有リンクを外部コピーに出さない', () => {
  for (const value of [
    note.url,
    'https://files.truefav.invalid/dropbox/secret',
    'https://files.truefav.invalid./local',
    'javascript:alert(1)',
    'file:///secret',
    'https://user:pass@example.com/',
    'https://example.com/\u202efoo',
    'https://example.com/x\\y',
    'https://exam\nple.com/',
  ]) {
    assert.equal(externalCardUrl(value), undefined);
    assert.equal(shareableCardLink({ ...note, memo: value }), undefined);
  }
  const file = 'https://www.dropbox.com/scl/fi/files/paper.pdf?rlkey=private';
  assert.equal(shareableCardLink({ ...note, url: file, text: body }), undefined);
  assert.equal(shareableCardLink({ ...note, memo: file }), undefined);
  assert.equal(
    shareableCardLink({ ...note, url: body, fileCloudUrl: file, file: { name: 'a', size: 0, modified: 0 } }),
    undefined,
  );
});
