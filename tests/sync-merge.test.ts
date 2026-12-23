import assert from 'node:assert/strict';
import test from 'node:test';
import { canMergeMemos, comparePendingMemo, memoBase } from '../src/lib/sync-merge';
import type { Bookmark } from '../src/lib/types';

// 保存先の接続やデータベースがなくても、編集前・手元・受信の3版だけで判断できる。
const first: Bookmark = {
  kind: 'bookmark',
  id: 'merge-test',
  url: 'https://example.org/article',
  title: '記事',
  text: '',
  memo: 'メモ',
  tags: ['資料', '共有'],
  savedAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const second = '2026-01-02T00:00:00.000Z';
const third = '2026-01-03T00:00:00.000Z';

test('送信後に再編集したとき、未確認の版と同じ受信内容だけを再確認する', () => {
  const sent = { ...first, memo: '送信したメモ', updatedAt: second };
  const local = { ...first, memo: '送信後に編集', updatedAt: third };
  const compare = (remote: Bookmark) => comparePendingMemo(local, remote, memoBase(first), memoBase(sent));
  assert.equal(compare(sent).kind, 'verify');
  assert.equal(compare({ ...sent, tags: ['資料'] }).kind, 'conflict');
  assert.equal(compare({ ...sent, pageImage: '' }).kind, 'conflict');
  assert.equal(compare(first).kind, 'keep');
});

test('競合時はメモの選択を保留して共有タグの解除を先に反映し、元の3版を変更しない', () => {
  const local = { ...first, memo: 'PC', updatedAt: third };
  const remote = { ...first, memo: 'スマホ', tags: ['資料'], updatedAt: second };
  const base = memoBase(first);
  const original = structuredClone([local, remote, base]);
  const result = comparePendingMemo(local, remote, base);
  assert.equal(result.kind, 'conflict');
  assert.ok(result.tagUpdate);
  assert.deepEqual(result.tagUpdate.tags, ['資料']);
  assert.equal(result.tagUpdate.memo, local.memo);
  assert.ok(result.tagUpdate.updatedAt > local.updatedAt);
  assert.equal(result.conflict.localUpdatedAt, result.tagUpdate.updatedAt);
  assert.deepEqual([local, remote, base], original);
});

test('メモとタイトルを別々に編集したら、受信の向きによらず同じ内容と版に統合する', () => {
  const a = { ...first, memo: '更新', updatedAt: second };
  const b = { ...first, title: '新しい題名', updatedAt: third };
  for (const [local, remote] of [
    [a, b],
    [b, a],
  ]) {
    const result = comparePendingMemo(local, remote, memoBase(first));
    assert.equal(result.kind, 'merge');
    assert.deepEqual(result.merged, { ...b, memo: a.memo, updatedAt: '2026-01-03T00:00:00.001Z' });
    assert.deepEqual(result.received, memoBase(remote));
  }
});

test('削除・ゴミ箱・画像を指定したカードの再登録では通常の版の比較に戻す', () => {
  assert.equal(canMergeMemos(first, { ...first, trashedAt: second }), false);
  assert.equal(canMergeMemos({ ...first, deletedAt: second }, first), false);
  const savedAgain = { ...first, savedAt: second, updatedAt: second };
  assert.equal(canMergeMemos({ ...first, pageImage: '' }, savedAgain), false);
  assert.equal(canMergeMemos(first, { ...first, updatedAt: second }), true);
});
