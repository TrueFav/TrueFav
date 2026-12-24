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
import { panelLinkFilter, sidePanelCandidates } from '../src/lib/side-panel';
import { newTabSuggestionsKey, openTabsKey, searchFilterKey } from '../src/lib/quick-search';
import { companionId, registerNewTab } from '../src/lib/new-tab';
import { searchOnlyKey } from '../src/lib/new-tab-layout';
import { registerSearch } from '../src/lib/search-command';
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
  assert.deepEqual(await quickLinks(api, '森林', 1, true), [
    {
      url: first.url,
      title: first.title,
      detail: { kind: 'detail', id: first.id, savedAt: first.savedAt },
    },
  ]);
  // 同じキャッシュからでも新しいタブやアドレスバー向けの候補にはIDを含めない。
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

test('入力前の候補はメインで最後に選んだリンク5件。新しいタブの記録・取得には共有許可も必要', async (t) => {
  const links: Bookmark[] = [];
  t.after(async () => {
    await setSearchRanking(false);
    await removePosts(links.map((l) => l.id));
  });
  for (let i = 0; i < 7; i++) {
    links.push(
      await saveBookmark(
        {
          url: 'https://search.example/recent/' + i,
          title: '記事 ' + i,
          text: '概要',
          memo: '非公開',
          tags: [i % 2 ? '奇数' : '偶数'],
        },
        'new',
      ),
    );
  }
  const local: Record<string, unknown> = {};
  type Listener = Parameters<typeof chrome.runtime.onMessage.addListener>[0];
  let internal!: Listener;
  let external!: Listener;
  const id = 'main';
  const getURL = (name: string) => 'chrome-extension://' + id + '/' + name;
  const api = {
    runtime: {
      id,
      getURL,
      getManifest: () => ({ web_accessible_resources: [{ resources: ['page-panel.html'] }] }),
      onMessage: { addListener: (f: Listener) => (internal = f) },
      onMessageExternal: { addListener: (f: Listener) => (external = f) },
      sendMessage: async () => {},
    },
    permissions: { onRemoved: { addListener() {} }, contains: async () => true },
    tabs: { query: async () => [{ id: 12, title: 'ブラウザ上の題', url: links[0].url }] },
    storage: { local: { get: async () => ({ ...local }) }, onChanged: { addListener() {} } },
  } as unknown as typeof chrome;
  registerNewTab(api, async () => undefined);
  registerSearch(api, async () => undefined);
  const query = (newTab: boolean, message: object) =>
    new Promise<unknown>((resolve) => {
      const sender = {
        frameId: 0,
        documentLifecycle: 'active',
        tab: { id: 9, active: true, incognito: false },
        id: newTab ? companionId : id,
        url: newTab ? 'chrome-extension://' + companionId + '/new-tab.html' : getURL('quick-search.html'),
      } as chrome.runtime.MessageSender;
      const listener = newTab ? external : internal;
      listener(message, sender, resolve);
    });
  const suggest = (newTab: boolean, recent?: unknown, text = '') =>
    query(newTab, {
      type: newTab ? 'truefav.new-tab.suggest' : 'truefav:quick-search:suggest',
      includeTabs: true,
      recent,
      text,
    });
  const choose = (url: string) => query(true, { type: 'truefav.new-tab.chosen', url });
  const expected = (...indexes: number[]) =>
    indexes.map((i) => ({ url: links[i].url, title: links[i].title }));
  await setSearchRanking(true);
  await choose(links[0].url);
  assert.deepEqual(await searchRanking(), []);
  for (const link of links) await recordSearchChoice(link.url);
  assert.deepEqual(await suggest(true, true), []);
  local[newTabSuggestionsKey] = true;
  await choose(links[0].url);
  await choose(links[0].url);
  await choose(links[1].url);
  await choose('https://search.example/never-saved');
  for (const newTab of [false, true]) {
    assert.deepEqual(await suggest(newTab), []);
    assert.deepEqual(await suggest(newTab, 'true'), []);
    assert.deepEqual(await suggest(newTab, true, ' '), []);
    assert.deepEqual(await suggest(newTab, true), expected(1, 0, 6, 5, 4));
  }
  local[searchOnlyKey] = true;
  assert.deepEqual(await suggest(true, true), [], 'New Tabの検索欄だけを表示中は最近の候補も渡さない');
  assert.deepEqual(await suggest(false, true), expected(1, 0, 6, 5, 4), '本体のクイック検索は維持する');
  assert.deepEqual(await suggest(true, false, '記事 6'), expected(6), '明示的に入力した語の候補は維持する');
  local[searchOnlyKey] = false;
  local[searchFilterKey] = { tag: '偶数' };
  assert.deepEqual(await suggest(true, true), expected(0, 6, 4, 2));
  local[openTabsKey] = true;
  const withTab = [{ ...expected(0)[0], tabId: 12 }, ...expected(6, 4, 2)];
  assert.deepEqual(await suggest(false, true), withTab);
  assert.deepEqual(await suggest(true, true), withTab);
  assert.deepEqual(
    await query(true, { type: 'truefav.new-tab.suggest', text: '', recent: true }),
    expected(0, 6, 4, 2),
  );
  await updateTrash([links[0]], 'move');
  await removePosts([links[6].id]);
  assert.deepEqual(await suggest(false, true), expected(4, 2));
  await setSearchRanking(false);
  await choose(links[4].url);
  assert.deepEqual(await suggest(false, true), []);
  assert.deepEqual(await suggest(true, true), []);
  assert.equal(await searchRanking(), undefined);
});

test('入力前の絞り込みも通常検索と同様に内部URL・無効なリンク・ファイル・削除済みを除外する', () => {
  const item = { kind: 'bookmark', url: 'https://site.example/', tags: [] } as unknown as Bookmark;
  const allowed = panelLinkFilter({ mode: 'all' });
  assert.ok(allowed(item));
  for (const changes of [
    { url: 'https://note.truefav.invalid/123' },
    { url: 'https://deleted.invalid/123' },
    { url: 'not a url' },
    { url: 'javascript:void(0)' },
    { file: { name: 'sample', size: 5, modified: 0 } },
    { trashedAt: '2026-01-01' },
    { deletedAt: '2026-01-01' },
    { purged: true as const },
  ])
    assert.equal(allowed({ ...item, ...changes }), false);
});
