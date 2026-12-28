import assert from 'node:assert/strict';
import { test } from 'node:test';
import 'fake-indexeddb/auto';
import { articleVersionKey } from '../src/lib/article-store';
import { changeDaily } from '../src/lib/daily-store';
import {
  articleAtOpen,
  readPosition,
  readingPrefix,
  savePosition,
  type ReadingPoint,
} from '../src/lib/reading-position';
import { listPending, listPosts, saveNote, updateTags, updateTrash } from '../src/lib/repository';
import { getMeta, setMeta } from '../src/lib/repository-state';

const memo = '位置のテスト用本文です。'.repeat(30);
const point: ReadingPoint = { part: 'memo', fraction: 0.35, character: 74 };
const create = async () => changeDaily(await saveNote({ memo }), { resume: true });

test('「続きから」を指定したカードだけに位置を保存する。本文も同期キューも増やさない', async () => {
  const note = await saveNote({ memo });
  const key = readingPrefix + note.id;
  await savePosition(note, point);
  assert.equal(await getMeta(key), undefined);
  const card = await changeDaily(note, { resume: true });
  const before = await listPending();
  await savePosition(card, point);
  assert.deepEqual(await readPosition(card), point);
  assert.deepEqual(await listPending(), before);
  const row = await getMeta(key);
  assert(!JSON.stringify(row).includes(note.url));
  assert(!JSON.stringify(row).includes('テスト用本文'));
  await savePosition(card, null);
  assert.equal(await readPosition(card), undefined);
});

test('解除後に古い詳細画面から書き込まれても復活せず、付け直しても先頭', async () => {
  const card = await create();
  await savePosition(card, point);
  const removed = await changeDaily(card, { resume: false });
  await savePosition(card, point);
  assert.equal(await getMeta(readingPrefix + card.id), undefined);
  const resumed = await changeDaily(removed, { resume: true });
  assert.equal(await readPosition(resumed), undefined);
  await savePosition(resumed, point);
  await updateTrash([resumed], 'move');
  await savePosition(resumed, point);
  assert.equal(await getMeta(readingPrefix + card.id), undefined);
});

test('タグやタイトルの更新ではメモの位置を維持し、参照先の違いと旧版の記録を区別する', async () => {
  const card = await create();
  await savePosition(card, point);
  await updateTags([card.id], ['読書']);
  const tagged = (await listPosts()).find((row) => row.id === card.id)!;
  assert.equal(tagged.kind, 'bookmark');
  assert.notEqual(tagged.updatedAt, card.updatedAt);
  assert.deepEqual(await readPosition(tagged), point);
  const renamed = await saveNote({ memo, title: '読み物', tags: tagged.tags }, tagged);
  assert.deepEqual(await readPosition(renamed), point);
  const later = { ...point, character: 92 };
  await savePosition(card, later);
  assert.deepEqual(await readPosition(renamed), later);
  assert.equal(await readPosition({ ...renamed, url: 'https://example.org/elsewhere' }), undefined);
  assert.equal(await readPosition({ ...renamed, memo: memo.replace('用', '中') }), undefined);
  const legacy = { ...point, savedAt: card.savedAt, updatedAt: card.updatedAt, resume: card.daily!.resume };
  await setMeta(readingPrefix + card.id, legacy);
  assert.deepEqual(await readPosition(card), point);
  assert.equal(await readPosition(renamed), undefined);
});

test('メモ本文を変更したら先頭。古い画面の位置や不正値で現在位置を上書きしない', async () => {
  const card = await create();
  await savePosition(card, point);
  assert.equal(card.kind, 'bookmark');
  const edited = await saveNote({ memo: memo + '追記' }, card);
  assert.equal(await readPosition(edited), undefined);
  const newer = { ...point, character: 108 };
  await savePosition(edited, newer);
  await savePosition(card, null);
  await savePosition(edited, { ...point, fraction: NaN });
  await savePosition(edited, { ...point, character: -1 });
  assert.deepEqual(await readPosition(edited), newer);
});

test('記事の版が変わればカードの更新日時が同じでも復元しない', async () => {
  const card = await create();
  const version = articleVersionKey(card.id);
  await setMeta(version, { id: card.id, updatedAt: card.updatedAt, digest: 'before' });
  const article = { ...point, part: 'article' as const };
  const opened = await articleAtOpen(card.id);
  await savePosition(card, article, opened);
  assert.deepEqual(await readPosition(card), article);
  await updateTags([card.id], ['記事']);
  const tagged = (await listPosts()).find((row) => row.id === card.id)!;
  assert.deepEqual(await readPosition(tagged), article);
  await setMeta(version, { id: card.id, updatedAt: card.updatedAt, digest: 'after' });
  assert.equal(await readPosition(tagged), undefined);
  await savePosition(card, article, opened);
  assert.equal(await readPosition(tagged), undefined);
  await setMeta(version, {
    id: card.id,
    updatedAt: new Date(Date.parse(card.updatedAt) + 1).toISOString(),
    digest: null,
  });
  assert.equal(await readPosition(tagged), undefined);
});
