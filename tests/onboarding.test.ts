import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { createBookmark } from '../src/lib/bookmark';
import { commitWrites, request } from '../src/lib/indexed-db';
import { decodeProgress, libraryMilestones, nextStep, type Progress } from '../src/lib/onboarding';
import { markFirstSave } from '../src/lib/onboarding-store';
import { openLibrary } from '../src/lib/profile-context';

const fresh = (): Progress => ({ ...decodeProgress(null), started: true });
const available = () => true;

test('案内の進捗には目的と完了した操作だけを残し、未知のフィールドや不正な値を除く', () => {
  assert.deepEqual(decodeProgress('['), decodeProgress(null));
  assert.deepEqual(
    decodeProgress(
      JSON.stringify({
        goals: ['notes', 'unknown', 'notes', 'social'],
        done: ['search', 'transfer', 'tags'],
        found: true,
        skipped: 'true',
        query: '窓際',
        cards: ['sample'],
      }),
    ),
    { goals: ['notes', 'social'], started: false, skipped: false, found: true, done: ['search', 'tags'] },
  );
});

test('既存利用者や復元だけでは開始しない。本人の保存後は検索、次回起動で任意の同期を案内する', () => {
  const stats = { count: 1, tagged: false, older: false };
  assert.equal(nextStep(decodeProgress(null), stats, true, available), undefined);
  assert.equal(nextStep(fresh(), stats, false, available), 'search');
  assert.equal(nextStep(fresh(), stats, true, available), 'sync');
  assert.equal(
    nextStep(fresh(), stats, true, (step) => step !== 'sync'),
    'search',
  );
  assert.equal(nextStep({ ...fresh(), skipped: true }, stats, true, available), undefined);
  assert.equal(nextStep({ ...fresh(), done: ['search', 'sync'] }, stats, true, available), undefined);
});

test('本人のタグと保存期間で案内を変える。今日のメモ・削除済み・保存元タグを混ぜない', async () => {
  const row = await createBookmark({ title: 'A', text: '', url: 'https://example.org/guide' });
  const recent = { ...row, savedAt: '2026-12-21T12:00:00', tags: ['example.org'] };
  const prior = { ...recent, savedAt: '2026-12-20T12:00:00' };
  const stats = libraryMilestones(
    [
      recent,
      recent,
      recent,
      { ...prior, daily: { journal: '2026-12-20' } },
      { ...prior, tags: ['旅行'], trashedAt: '2026-12-23T12:00:00' },
      { ...prior, deletedAt: '2026-12-23T12:00:00' },
    ],
    '2026-12-27',
  );
  assert.deepEqual(stats, { count: 3, tagged: false, older: false });
  assert.equal(nextStep(fresh(), stats, false, available), 'tags');
  const tagged = libraryMilestones([recent, recent, { ...prior, tags: ['旅'] }], '2026-12-27');
  assert.deepEqual(tagged, { count: 3, tagged: true, older: true });
  assert.equal(nextStep({ ...fresh(), goals: ['ai'] }, tagged, false, available), 'ai');
  assert.equal(
    nextStep({ ...fresh(), goals: ['ai'] }, tagged, false, (step) => step !== 'ai'),
    'rediscover',
  );
  assert.equal(nextStep(fresh(), { ...tagged, count: 5 }, false, available), 'board');
  assert.equal(
    nextStep({ ...fresh(), done: ['board', 'rediscover'] }, { ...tagged, count: 10 }, false, available),
    'ai',
  );
});

test('最初の保存だけに付ける合図は、取り消し時は残らず、既存カードを編集しても再発行されない', async (t) => {
  const db = await openLibrary('onboarding-test');
  t.after(() => {
    db.close();
    indexedDB.deleteDatabase('onboarding-test');
  });
  const transaction = () => db.transaction(['meta', 'posts'], 'readwrite');
  const read = () => request(db.transaction('meta').objectStore('meta').get('first-personal-save'));
  const tx = transaction();
  await assert.rejects(
    commitWrites(tx, async () => {
      await markFirstSave(tx);
      throw new Error('cancel');
    }),
    /cancel/,
  );
  assert.equal(await read(), undefined);
  const insertion = transaction();
  await commitWrites(insertion, async () => {
    await markFirstSave(insertion);
    insertion.objectStore('posts').put({ id: 'only', title: '架空の資料' });
  });
  assert.equal(await read(), true);
  const later = transaction();
  await commitWrites(later, async () => {
    later.objectStore('meta').delete('first-personal-save');
    await markFirstSave(later);
  });
  assert.equal(await read(), undefined);
});
