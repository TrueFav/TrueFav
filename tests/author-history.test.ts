import test from 'node:test';
import assert from 'node:assert/strict';
import { authorHistory } from '../src/lib/author-history';
import type { Bookmark, Favorite, Post } from '../src/lib/types';
import { attached, red } from './image-fixture';

const icon = 'data:image/webp;base64,' + red;
const captured = 'https://images.example/avatar.webp';

function page(day: number, fields: Partial<Bookmark> = {}): Bookmark {
  return {
    kind: 'bookmark',
    id: String(day),
    url: 'https://example.org/' + day + '?personal=secret',
    title: '非公開のタイトル',
    text: '非公開の本文',
    memo: '非公開のメモ',
    tags: ['非公開のタグ'],
    savedAt: '2026-10-01T00:00:00.000Z',
    updatedAt: new Date(Date.UTC(2026, 10, day)).toISOString(),
    ...fields,
  };
}

const post: Post = {
  ...page(1),
  kind: 'post',
  author: { name: '花子', handle: 'hanako', avatarUrl: captured },
  url: 'https://x.com/hanako/status/1',
  media: [],
  links: [],
  postedAt: null,
  source: 'like',
};

test('投稿者の候補は手動の設定を優先し、過去のアイコンも最近の更新順に選べる', () => {
  const revised = {
    ...post,
    id: '2',
    authorOverride: '花子',
    avatarOverride: icon,
    updatedAt: page(2).updatedAt,
  };
  const recent = {
    ...revised,
    id: '3',
    url: 'https://twitter.com/hanako/status/3',
    updatedAt: page(3).updatedAt,
  };
  const manual = page(4, { authorOverride: '別名', attachments: attached() });
  const items: Favorite[] = [post, revised, manual, recent];
  assert.deepEqual(authorHistory(items, ''), [
    { name: '別名', site: 'example.org' },
    { name: '花子', avatar: icon, handle: 'hanako', site: 'x.com' },
    { name: '花子', avatar: captured, handle: 'hanako', site: 'x.com' },
  ]);
  assert.equal(items[0], post);
  assert.deepEqual(authorHistory(items, '非公開'), []);
  assert.deepEqual(authorHistory(items, 'secret'), []);
});

test('同名の投稿者をアカウントと保存元で区別し、複数の語で絞り込める', () => {
  const a = page(2, { url: 'https://x.com/flower/status/2', authorOverride: '花子' });
  const b = page(3, {
    url: 'https://bsky.app/profile/hanako/post/3',
    social: { network: 'bluesky', actions: ['like'], author: { name: '花子', handle: 'hanako' } },
  });
  const pixiv = page(4, {
    url: 'https://www.pixiv.net/artworks/123',
    pixiv: { author: '花子', authorId: '345' },
  });
  const items = [a, b, post, pixiv];
  assert.equal(authorHistory(items, '花子').length, 4);
  assert.equal(authorHistory(items, '＠ＨＡＮＡＫＯ').length, 2);
  assert.deepEqual(authorHistory(items, '花子　@Hana bsky'), [
    { name: '花子', handle: 'hanako', site: 'bsky.app' },
  ]);
  assert.deepEqual(authorHistory(items, '345'), [{ name: '花子', handle: '345', site: 'pixiv.net' }]);
});

test('編集中、削除済み、壊れたURLのカードを除き、名前かアイコンがあれば候補にする', () => {
  const items = [
    page(1, { authorOverride: '自分' }),
    page(2, { authorOverride: 'ゴミ箱', trashedAt: post.updatedAt }),
    page(3, { avatarOverride: icon, deletedAt: post.updatedAt }),
    page(4, { authorOverride: '完全削除', purged: true }),
    page(5, { authorOverride: '壊れたURL', url: '://%' }),
    page(6, { avatarOverride: icon }),
    page(7),
  ];
  assert.deepEqual(authorHistory(items, '', '1'), [{ name: '', avatar: icon, site: 'example.org' }]);
});

test('履歴は検索と重複の整理を済ませてから20件まで表示する', () => {
  const items = Array.from({ length: 24 }, (_, i) => page(i + 1, { authorOverride: '投稿者' + (i + 1) }));
  items.push(page(25, { authorOverride: '投稿者24' }));
  const recent = authorHistory(items, '');
  assert.equal(recent.length, 20);
  assert.equal(recent[0].name, '投稿者24');
  assert.equal(recent.at(-1)?.name, '投稿者5');
  const older = authorHistory(items, '', undefined, 20);
  assert.deepEqual(
    older.map((choice) => choice.name),
    ['投稿者4', '投稿者3', '投稿者2', '投稿者1'],
  );
  assert.deepEqual(authorHistory(items, '投稿者3'), [{ name: '投稿者3', site: 'example.org' }]);
});

test('検索と除外を適用してからページを分け、同じ人を重ねず古い候補を選べる', () => {
  const items = Array.from({ length: 44 }, (_, i) =>
    page(i + 1, { authorOverride: (i % 2 ? '空' : '海') + (i + 1) }),
  );
  items.push(page(45, { authorOverride: '海43' }), page(0, { authorOverride: '海43' }));
  const recent = authorHistory(items, '海', '3');
  const older = authorHistory(items, '海', '3', 20);
  assert.equal(recent.length, 20);
  assert.equal(recent[0].name, '海43');
  assert.equal(recent.at(-1)?.name, '海5');
  assert.deepEqual(older, [{ name: '海1', site: 'example.org' }]);
  assert.deepEqual(authorHistory(items, '海', '3', 40), []);
  assert.deepEqual(authorHistory(items, '', undefined, -1), []);
  assert.deepEqual(authorHistory(items, '', undefined, 0.5), []);
});
