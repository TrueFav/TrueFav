import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canMergeMemos,
  comparePendingMemo,
  memoBase,
  mergedMemo,
  retainBookmarkChoices,
} from '../src/lib/sync-merge';
import type { Bookmark, NoteLink, Post } from '../src/lib/types';

const first = '2026-01-01T00:00:00.000Z';
const second = '2026-01-02T00:00:00.000Z';
const third = '2026-01-03T00:00:00.000Z';
const wiki: NoteLink = { kind: 'wiki', target: '東京', id: 'web-' + 'a'.repeat(64), followTitle: true };
const markdown: NoteLink = { kind: 'markdown', target: 'kyoto.md', id: 'web-' + 'b'.repeat(64) };
const initial: Bookmark = {
  kind: 'bookmark',
  id: 'link-test',
  url: 'https://example.org/travel',
  title: '旅行',
  text: '',
  tags: [],
  memo: '[[東京]]',
  noteLinks: [wiki],
  savedAt: first,
  updatedAt: first,
};
const edited = { ...initial, memo: '[京都](kyoto.md)', noteLinks: [markdown], updatedAt: second };

test('タイトルとメモを別々に編集した場合は、受信の向きによらず採用したメモのリンクだけを残す', () => {
  const renamed = { ...initial, title: '行きたい場所', updatedAt: third };
  for (const changed of [
    edited,
    { ...edited, memo: '旅行先', noteLinks: undefined },
    { ...edited, memo: '', noteLinks: undefined },
  ]) {
    for (const [local, remote] of [
      [renamed, changed],
      [changed, renamed],
    ]) {
      const result = comparePendingMemo(local, remote, memoBase(initial));
      assert.equal(result.kind, 'merge');
      assert.equal(result.merged.kind, 'bookmark');
      assert.equal(result.merged.title, renamed.title);
      assert.equal(result.merged.memo, changed.memo || undefined);
      assert.deepEqual(result.merged.noteLinks, changed.noteLinks);
    }
  }
});

test('メモの競合時は手元と受信側のどちらを選んでもリンク先が対応する', () => {
  const local = { ...initial, memo: '初日は[[東京]]', updatedAt: third };
  const base = memoBase(initial);
  const result = comparePendingMemo(local, edited, base);
  assert.equal(result.kind, 'conflict');
  const { remoteMemo, remoteNoteLinks, remoteUpdatedAt } = result.conflict;
  assert.deepEqual(remoteNoteLinks, [markdown]);
  const received = { memo: remoteMemo, noteLinks: remoteNoteLinks, updatedAt: remoteUpdatedAt };
  assert.deepEqual(mergedMemo(local, local.memo, local, received, base, 'manual').noteLinks, [wiki]);
  assert.deepEqual(mergedMemo(local, remoteMemo, local, received, base, 'manual').noteLinks, [markdown]);
});

test('旧版のカードと投稿は同じ本文の参照先だけを補い、削除や再保存をまたがない', () => {
  const post: Post = {
    ...initial,
    kind: 'post',
    author: { name: '旅', handle: 'travel' },
    source: 'manual',
    postedAt: null,
    media: [],
    links: [],
  };
  for (const item of [initial, post]) {
    const legacy = { ...item, noteLinks: undefined, updatedAt: third };
    const repaired = retainBookmarkChoices(legacy, item);
    assert.deepEqual(repaired.noteLinks, [wiki]);
    assert.deepEqual(mergedMemo(repaired, item.memo!, legacy, memoBase(item)).noteLinks, [wiki]);
    for (const patch of [
      { memo: '別の[[東京]]' },
      { deletedAt: second },
      { trashedAt: second },
      { savedAt: second },
      { id: 'other' },
    ]) {
      const changed = { ...legacy, ...patch };
      assert.equal(retainBookmarkChoices(changed, item), changed);
      assert.equal(retainBookmarkChoices(legacy, { ...item, ...patch }), legacy);
    }
    assert.equal(canMergeMemos(legacy, { ...item, savedAt: second }), false);
  }
  const repaired = retainBookmarkChoices({ ...initial, noteLinks: undefined }, { ...initial, pageImage: '' });
  assert.equal(repaired.kind, 'bookmark');
  assert.equal(repaired.pageImage, '');
  assert.deepEqual(repaired.noteLinks, [wiki]);
});

test('同じ本文のリンクだけを変更した場合、別端末でのタグ変更も両立する', () => {
  const rebound = { ...initial, noteLinks: [{ ...wiki, id: markdown.id }], updatedAt: second };
  const tagged = { ...initial, tags: ['旅行'], updatedAt: third };
  for (const [local, remote] of [
    [rebound, tagged],
    [tagged, rebound],
  ]) {
    const result = comparePendingMemo(local, remote, memoBase(initial));
    assert.equal(result.kind, 'merge');
    assert.deepEqual(result.merged.noteLinks, rebound.noteLinks);
    assert.deepEqual(result.merged.tags, tagged.tags);
  }
});

test('未確認の送信内容にはリンク先も記録し、同じ本文と時刻でも別のリンク先なら送信済みとみなさない', () => {
  const sent = structuredClone(edited);
  const before = memoBase(sent);
  sent.noteLinks[0].id = wiki.id;
  assert.deepEqual(before.noteLinks, [markdown]);
  const local = { ...initial, memo: '再編集', noteLinks: undefined, updatedAt: third };
  assert.equal(comparePendingMemo(local, edited, memoBase(initial), before).kind, 'verify');
  assert.equal(comparePendingMemo(local, sent, memoBase(initial), before).kind, 'conflict');
});
