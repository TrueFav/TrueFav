import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import {
  countPending,
  getMeta,
  listRecords,
  mergeRemote,
  recordSearchChoice,
  removePosts,
  saveBookmark,
  searchRanking,
  setSearchRanking,
  updateTrash,
} from '../src/lib/repository';
import { linkUsage, openedLink, rankedLinks, rankingKey, type LinkUsage } from '../src/lib/search-ranking';
import { sidePanelCandidates } from '../src/lib/side-panel';
import { quickLinks } from '../src/lib/quick-search-results';
import type { Bookmark } from '../src/lib/types';

test('よく開く・最近の両方を考慮し、古い集計と壊れた行は候補の上位を占めない', () => {
  const day = 86400000;
  const now = 200 * day;
  const rows = [
    { id: '1', last: now - 160 * day, count: 500 },
    { id: '2', last: now - 2 * day, count: 3 },
    { id: '3', last: now, count: 1 },
  ];
  assert.deepEqual(rankedLinks(rows, now), ['2', '3', '1']);
  assert.deepEqual(
    linkUsage([...rows, { id: '4', last: 0, count: 3 }, { id: '5', last: now, count: '3' }, null]),
    rows,
  );
  let saved: LinkUsage[] = [];
  for (let i = 1; i <= 205; i++) saved = openedLink(saved, String(i), now + i);
  assert.equal(saved.length, 200);
  assert.equal(saved[199].id, '6');
  saved = openedLink(saved, '9', now + 600);
  assert.equal(saved.length, 200);
  assert.deepEqual(saved[0], { id: '9', count: 2, last: now + 600 });
});

test('開いた保存リンクだけを任意で記録し、並び替えに使っても同期待ちやカードを変更しない', async (t) => {
  const links: Bookmark[] = [];
  for (let i = 0; i < 9; i++) {
    links.push(
      await saveBookmark(
        {
          url: 'https://search.example/forest/' + i,
          title: '森林案内 ' + i,
          text: '説明',
          memo: '非公開メモ',
          tags: [i === 1 ? '緑' : '散歩'],
        },
        'new',
      ),
    );
  }
  t.after(async () => {
    await setSearchRanking(false);
    await removePosts(links.map((l) => l.id));
  });
  const before = await listRecords(),
    pending = await countPending();
  const [first, other, third] = links;
  await recordSearchChoice(first.url);
  assert.equal(await searchRanking(), undefined);
  await setSearchRanking(true);
  await recordSearchChoice('https://search.example/forest/unlisted');
  assert.deepEqual(await searchRanking(), []);
  await Promise.all([
    recordSearchChoice(first.url),
    recordSearchChoice(other.url),
    recordSearchChoice(first.url),
  ]);
  const ranking = await searchRanking();
  assert.deepEqual(ranking, [first.id, other.id]);
  const meta = await getMeta<LinkUsage[]>(rankingKey);
  assert.equal(meta?.find((r) => r.id === first.id)?.count, 2);
  assert.doesNotMatch(JSON.stringify(meta), /search.example|forest|森林|非公開|散歩/);
  assert.deepEqual(await listRecords(), before);
  assert.equal(await countPending(), pending);
  const settings = { mode: 'bookmarks' } as const;
  const without = sidePanelCandidates(links, settings);
  assert.deepEqual(sidePanelCandidates(links, settings, { ranking }), without);
  const ranked = sidePanelCandidates(links, settings, { query: '森林', limit: 2, ranking });
  assert.deepEqual(ranked.items, [first, other]);
  assert.equal(ranked.first, first);
  const pinned = sidePanelCandidates(links, settings, {
    query: '森林',
    limit: 2,
    ranking,
    links: [third.id],
  });
  assert.deepEqual(pinned.items, [third, first]);
  assert.equal(pinned.first, third);
  assert.deepEqual(sidePanelCandidates(links, { ...settings, tag: '緑' }, { query: '森林', ranking }).items, [
    other,
  ]);
  assert.deepEqual(
    sidePanelCandidates(links, settings, {
      query: '森林',
      limit: 1,
      ranking,
      excludeUrls: new Set([first.url]),
    }).items,
    [other],
  );
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const api = { storage: { local: { get: async () => ({}) } } } as unknown as typeof chrome;
  assert.deepEqual(await quickLinks(api, '森林', 1), [{ url: first.url, title: first.title }]);
  t.mock.timers.tick(30000);
  t.mock.timers.reset();
  await updateTrash([first], 'move');
  await recordSearchChoice(first.url);
  assert.deepEqual(await searchRanking(), [other.id]);
  const now = new Date(Date.now() + 2000).toISOString();
  await mergeRemote({ ...other, updatedAt: now, trashedAt: now });
  assert.deepEqual(await searchRanking(), []);
  await recordSearchChoice(third.url);
  await removePosts([third.id]);
  assert.deepEqual(await searchRanking(), []);
  await recordSearchChoice(links[4].url);
  await Promise.all([recordSearchChoice(links[4].url), setSearchRanking(false)]);
  assert.equal(await getMeta(rankingKey), undefined);
});
