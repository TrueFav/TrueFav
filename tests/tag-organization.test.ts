import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutOwner, orderTags, planTagMerge, tagVariants } from '../src/lib/tag-organization';
import { checkedBatchTags } from '../src/lib/batch-tags';
import { searchCriteria } from '../src/lib/library-shortcuts';
import type { Favorite } from '../src/lib/types';

const card = (id: string, tags: string[], url = 'https://example.com/' + id): Favorite => ({
  id,
  kind: 'bookmark',
  url,
  title: id,
  text: '',
  tags,
  savedAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
});

test('表記揺れは提案だけに留め、数字・記号の違いを維持する', () => {
  assert.deepEqual(
    tagVariants(['Ｗｅｂ 開発', 'web-開発', 'Web開発', 'C', 'C++', 'HTML5', 'html', '・', '-']),
    [['Ｗｅｂ 開発', 'web-開発', 'Web開発']],
  );
});

test('順序未指定のタグは元の順番を維持し、0件のタグは復活させない', () => {
  const tags = ['a', 'b', 'c', 'd'].map((tag) => ({ tag, count: 1 }));
  assert.deepEqual(
    orderTags(tags, ['c', 'deleted', 'a']).map((row) => row.tag),
    ['c', 'a', 'b', 'd'],
  );
  assert.equal(tags[0].tag, 'a');
});

test('保存条件、単一タグ、端末の既定表示を使い分け、同じ条件は選んだ名前を優先する', () => {
  const query = searchCriteria({ tags: ['a'], text: 'art' });
  const a = { id: 'a', name: 'one', query, layout: 'compact' };
  const b = { ...a, id: 'b', name: 'two', layout: 'gallery' };
  assert.deepEqual(layoutOwner(query, [a, b], 'b'), { search: b });
  assert.deepEqual(layoutOwner({ tags: ['a'] }, [a, b]), { tag: 'a' });
  assert.equal(layoutOwner({ tags: ['a', 'b'] }, [a, b]), undefined);
  assert.equal(layoutOwner({}, [a, b]), undefined);
});

test('タグ統合ではゴミ箱・保存元・他のタグを保持し、重複を避け、同時更新を検出する', () => {
  const posts = [
    card('a', ['before', 'after', 'other']),
    card('b', ['before']),
    card('c', ['other']),
    { ...card('gone', ['before']), trashedAt: '2026-01-03T00:00:00Z' },
  ];
  const { changes, overLimit } = planTagMerge(posts, 'before', 'after');
  assert.equal(overLimit, 0);
  assert.deepEqual([...changes.keys()], ['a', 'b']);
  assert.deepEqual(changes.get('a')?.tags, ['after', 'other']);
  assert.deepEqual(changes.get('b')?.tags, ['after']);
  assert.throws(() => checkedBatchTags({ ...posts[0], tags: ['edited'] }, changes.get('a')!));
  assert.equal(planTagMerge(posts, 'before', 'before').changes.size, 0);
  assert.equal(planTagMerge(posts, 'before', 'example.com').skipped, 2);
  assert.equal(planTagMerge([card('a', ['example.com'])], 'example.com', 'other').changes.size, 0);
  assert.deepEqual(posts[0].tags, ['before', 'after', 'other']);
});
