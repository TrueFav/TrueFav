import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import 'fake-indexeddb/auto';
import { tagSelection, planTagChanges } from '../src/lib/batch-tags';
import {
  applyBatchTags,
  listPending,
  listRecords,
  markSynced,
  removePosts,
  saveBookmark,
  subscribe,
  updateMemo,
  updateTrash,
} from '../src/lib/repository';
import type { Favorite } from '../src/lib/types';
import { UserError } from '../src/lib/user-error';
import { attached } from './image-fixture';

const card = (id: string, url: string, tags: string[]): Favorite => ({
  kind: 'bookmark',
  id,
  url,
  title: id,
  text: '',
  savedAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  tags,
});

test('マイタグだけを集計し、別名の保存元・既存のタグ・選択外・ゴミ箱には触れない', () => {
  const rows = [
    card('a', 'https://www.youtube.com/', ['youtu.be', '旅行', '候補']),
    card('b', 'https://example.org/', ['youtu.be', '候補', 'example.org']),
    card('c', 'https://example.org/c', ['無関係']),
    { ...card('d', 'https://example.org/d', ['非表示']), trashedAt: '2026-01-01T00:00:00Z' },
  ];
  const { targets, counts } = tagSelection(rows, new Set(['a', 'b', 'd']));
  assert.deepEqual(
    new Map(counts),
    new Map([
      ['旅行', 1],
      ['候補', 2],
      ['youtu.be', 1],
    ]),
  );
  const { changes } = planTagChanges(targets, ['旅行', '旅行', 'youtube.com'], new Set(['候補', 'youtu.be']));
  assert.deepEqual(changes.get('a')?.tags, ['youtu.be', '旅行']);
  assert.deepEqual(changes.get('b')?.tags, ['example.org', '旅行', 'youtube.com']);
  assert.deepEqual(changes.get('b')?.removed, ['youtu.be', '候補']);
  assert.equal(changes.size, 2);
  assert.equal(planTagChanges(targets, ['候補'], new Set()).changes.size, 0);
  assert.deepEqual(rows[0].tags, ['youtu.be', '旅行', '候補']);
});

test('32個の上限は解除後に判定し、重複・表記ゆれ・追加解除の競合・文字数を検証する', () => {
  const tags = Array.from({ length: 32 }, (_, i) => String(i));
  const { targets } = tagSelection([card('a', 'https://example.org/', tags)], new Set(['a']));
  assert.equal(planTagChanges(targets, ['桜'], new Set()).overLimit, 1);
  const edit = planTagChanges(targets, ['か\u3099', 'が'], new Set(['0']));
  assert.equal(edit.overLimit, 0);
  assert.deepEqual(edit.changes.get('a')?.tags, [...tags.slice(1), 'が']);
  assert.throws(() => planTagChanges(targets, ['朝'], new Set(['朝'])), UserError);
  assert.throws(() => planTagChanges(targets, ['a'.repeat(81)], new Set()), UserError);
});

async function fixture(t: TestContext, name: string) {
  const posts = await Promise.all(
    ['one', 'two', 'three'].map((title, i) =>
      saveBookmark(
        {
          url: 'https://batch.example/' + name + '/' + title,
          title,
          text: 'メモの対象',
          memo: '保存済み',
          attachments: attached(),
          tags: [i === 2 ? '新規' : '候補', '残す'],
        },
        'new',
      ),
    ),
  );
  const ids = new Set(posts.map((p) => p.id));
  t.after(() => removePosts([...ids]));
  for (const p of posts) await markSynced(p.id, p.updatedAt);
  const { targets } = tagSelection(posts, ids);
  const changes = planTagChanges(targets, ['新規'], new Set(['候補'])).changes;
  assert.equal(changes.size, 2);
  const pending = async () => (await listPending()).filter((p) => ids.has(p.id));
  const read = async () => (await listRecords()).filter((p) => ids.has(p.id));
  return { posts, changes, pending, read };
}

test('変更するカードだけを更新して通知は一度、添付・メモ・変更不要なカードと保存日を維持', async (t) => {
  const { posts, changes, pending, read } = await fixture(t, 'success');
  const calls = t.mock.fn();
  const stop = subscribe(calls);
  try {
    await applyBatchTags(new Map());
    assert.equal(calls.mock.callCount(), 0);
    await applyBatchTags(changes);
    assert.equal(calls.mock.callCount(), 1);
    assert.deepEqual(new Set(calls.mock.calls[0].arguments[0].keys()), new Set(changes.keys()));
    assert.deepEqual(new Set((await pending()).map((p) => p.id)), new Set(changes.keys()));
    for (const item of await read()) {
      const prev = posts.find((p) => p.id === item.id)!;
      if (!changes.has(item.id)) assert.deepEqual(item, prev);
      else {
        assert.deepEqual(item.tags, [...prev.tags.filter((tag) => tag !== '候補'), '新規']);
        assert.deepEqual(item.attachments, prev.attachments);
        assert.equal(item.memo, prev.memo);
        assert.equal(item.savedAt, prev.savedAt);
      }
    }
  } finally {
    stop();
  }
});

for (const stale of ['memo', 'trash', 'limit'])
  test('途中の変更は保留中も含めて全件ロールバック ' + stale, async (t) => {
    const { posts, changes, pending, read } = await fixture(t, stale);
    if (stale === 'memo') await updateMemo(posts[1].id, '別の端末の編集');
    if (stale === 'trash') await updateTrash([posts[1]], 'move');
    if (stale === 'limit') changes.get(posts[1].id)!.tags = Array.from({ length: 33 }, (_, i) => String(i));
    const before = await read();
    const queue = await pending();
    await assert.rejects(applyBatchTags(changes), UserError);
    assert.deepEqual(await read(), before);
    assert.deepEqual(await pending(), queue);
  });
