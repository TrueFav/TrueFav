import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { cardBrowseOrder, swipeDirection } from '../src/lib/card-browse';
import { cardDetailHistory } from '../src/lib/card-detail-history';
import { recentCards, recordRecentCard, changeRecentCards, recentCardsKey } from '../src/lib/recent-cards';
import {
  getMeta,
  listRecords,
  markSynced,
  pendingIds,
  removePosts,
  saveNote,
  setMeta,
  updateTrash,
} from '../src/lib/repository';
import type { Favorite } from '../src/lib/types';

test('検索結果の順序を保ち、削除後に同じIDで再登録したカードや絞り込み対象外を飛ばす', () => {
  const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, savedAt: '1' }) as Favorite);
  const neighbors = cardBrowseOrder([c, d, a, b]);
  const records = [a, b, c, d, e];
  assert.deepEqual(neighbors(a, records), { previous: d, next: b, position: 3, total: 4 });
  assert.equal(neighbors(e, records), undefined);
  const changed = [e, { ...b, savedAt: '2' }, { ...d, trashedAt: '1' }, c, a];
  assert.deepEqual(neighbors(a, changed), { previous: c, next: undefined, position: 2, total: 2 });
  assert.equal(neighbors({ ...b, savedAt: '2' }, changed), undefined);
  const history = cardDetailHistory(a);
  history.visit(c);
  history.replace(b);
  assert.equal(history.back(), a);
  assert.equal(history.forward(), b);
});

test('左右の短いスワイプだけを採用し、スクロール、選択、指ぶれを無視する', () => {
  assert.equal(swipeDirection(-100, 5, 240), 'next');
  assert.equal(swipeDirection(90, -20, 320), 'previous');
  assert.equal(swipeDirection(60, 0, 50), undefined);
  assert.equal(swipeDirection(75, 45, 200), undefined);
  assert.equal(swipeDirection(-200, 2, 980), undefined);
});

test('最近開いたカードの記録は初期オフ。再訪、ゴミ箱、消去、停止後の書き込みを扱い同期対象を増やさない', async (t) => {
  const before = await getMeta(recentCardsKey);
  const ids: string[] = [];
  t.after(async () => {
    await removePosts(ids);
    for (const item of await listRecords())
      if (ids.includes(item.id)) await markSynced(item.id, item.updatedAt);
    await setMeta(recentCardsKey, before);
  });
  const a = await saveNote({ title: '試験', memo: '本文A', tags: [] });
  ids.push(a.id);
  const b = await saveNote({ title: '試験', memo: '本文B', tags: [] });
  ids.push(b.id);
  const pending = await pendingIds();
  await changeRecentCards('stop');
  await recordRecentCard(a);
  assert.equal(await recentCards(), undefined);
  await changeRecentCards('start');
  await recordRecentCard(a);
  await Promise.all([recordRecentCard(b), recordRecentCard(a)]);
  await changeRecentCards('start');
  assert.deepEqual(
    (await recentCards())?.entries,
    [a, b].map(({ id, savedAt }) => ({ id, savedAt })),
  );
  assert.deepEqual(await pendingIds(), pending);
  await updateTrash([a], 'move');
  await recordRecentCard(a);
  assert.deepEqual(
    (await recentCards())?.entries.map((entry) => entry.id),
    [b.id],
  );
  await changeRecentCards('clear');
  assert.deepEqual((await recentCards())?.entries, []);
  await recordRecentCard({ ...b, savedAt: 'stale' });
  assert.deepEqual((await recentCards())?.entries, []);
  await Promise.all([recordRecentCard(b), changeRecentCards('stop')]);
  await changeRecentCards('clear');
  assert.equal(await recentCards(), undefined);
});
