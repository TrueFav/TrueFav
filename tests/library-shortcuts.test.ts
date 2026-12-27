import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createShortcutStore,
  hasSearch,
  libraryShortcutsKey,
  mergeShortcuts,
  portableShortcuts,
  pinnedFirst,
  searchCriteria,
  searchKey,
  searchNameLimit,
} from '../src/lib/library-shortcuts';
import { getMeta, setMeta } from '../src/lib/repository';
import { UserError } from '../src/lib/user-error';

test('検索条件の上書きはIDと並びを維持し、同名のまま変更された条件を別タブから消さない', async () => {
  const store = createShortcutStore(true);
  const initial = await store.change({ type: 'save', name: '本', query: { text: '初版' } });
  const search = initial.searches[0];
  const before = await store.change({ type: 'save', name: '旅', query: { text: '喫茶店' } });
  const query = { text: '文庫', tags: ['未読'], journal: 'only' as const };
  const after = await store.change({ type: 'replace', search, query, name: search.name });
  query.tags.push('別の条件');
  assert.deepEqual(
    after.searches.map((s) => s.id),
    before.searches.map((s) => s.id),
  );
  assert.deepEqual(
    after.searches[1].query,
    searchCriteria({ text: '文庫', tags: ['未読'], journal: 'only' }),
  );
  await assert.rejects(store.change({ type: 'rename', search, name: '別名' }), UserError);
  await assert.rejects(store.change({ type: 'replace', search, name: search.name, query }), UserError);
  await assert.rejects(store.change({ type: 'delete', search }), UserError);
  await assert.rejects(
    store.change({ type: 'replace', search: after.searches[1], name: search.name, query: {} }),
  );
  assert.deepEqual(await store.load(), after);
});

test('saved search clones filter fields and excludes file permissions and unrelated data', () => {
  const input = {
    text: '窓際',
    tags: ['喫茶店', '本'],
    sourceSite: 'example.com',
    includeFiles: true,
    author: { key: 'https://example.com/author', label: '名前', extra: 'other' },
    workTag: { site: 'pixiv' as const, name: 'カフェ', extra: 'info' },
    sort: 'posted-asc' as const,
    kind: 'image' as const,
  };
  const query = searchCriteria(input);
  input.author.label = '変更後';
  input.workTag.name = '変更後';
  input.tags.pop();
  assert.deepEqual(query, {
    text: '窓際',
    tags: ['喫茶店', '本'],
    sourceSite: 'example.com',
    author: { key: 'https://example.com/author', label: '名前' },
    workTag: { site: 'pixiv', name: 'カフェ' },
    sort: 'posted-asc',
    kind: 'image',
  });
  assert.equal(searchKey(query), searchKey({ ...query, tags: ['本', '喫茶店'], author: input.author }));
  assert.notEqual(searchKey(query), searchKey({ ...query, author: undefined }));
  assert.equal(hasSearch(searchCriteria({ text: '   ' })), false);
  assert.equal(hasSearch(searchCriteria({ sort: 'posted-desc' })), true);
  assert.equal(hasSearch(searchCriteria({ untagged: true })), true);
  assert.deepEqual(searchCriteria({ kind: 'untagged' }), searchCriteria({ kind: 'all', untagged: true }));
  assert.equal(searchCriteria({ kind: 'articles', untagged: true }).kind, 'articles');
});

test('日誌の表示範囲を単独で保存し、復元時に不明な値を受け付けない', async () => {
  const store = createShortcutStore(true);
  const keys = new Set([searchKey(searchCriteria({}))]);
  for (const journal of ['include', 'exclude', 'only'] as const) {
    const query = searchCriteria({ journal });
    assert.ok(hasSearch(query));
    keys.add(searchKey(query));
    await store.change({ type: 'save', name: journal, query });
  }
  assert.equal(keys.size, 4);
  const snapshot = await store.load();
  assert.deepEqual(
    snapshot.searches.map((row) => row.query.journal),
    ['only', 'exclude', 'include'],
  );
  assert.deepEqual(portableShortcuts(snapshot), snapshot);
  const invalid = { ...snapshot.searches[0].query, journal: 'unknown' };
  assert.throws(() =>
    portableShortcuts({ pinned: [], searches: [{ ...snapshot.searches[0], query: invalid }] }),
  );
});

test('pinning preserves counts and keeps missing tags available to unpin', () => {
  const rows = [
    { tag: '散歩', count: 5 },
    { tag: 'お店', count: 3 },
    { tag: '本', count: 1 },
  ];
  assert.deepEqual(pinnedFirst(rows, ['本', '読書']), [
    { tag: '本', count: 1 },
    { tag: '読書', count: 0 },
    { tag: '散歩', count: 5 },
    { tag: 'お店', count: 3 },
  ]);
  assert.equal(pinnedFirst(rows, []), rows);
  assert.equal(rows[0].tag, '散歩');
});

test('demo edits stay in memory and never read or modify this device’s saved searches', async () => {
  const demo = createShortcutStore(true);
  const device = createShortcutStore(false);
  await device.change({ type: 'pin', tag: '個人', pinned: true });
  assert.deepEqual(await demo.load(), { searches: [], pinned: [] });
  await demo.change({ type: 'pin', tag: '店', pinned: true });
  const query = { text: '窓際' };
  const first = await demo.change({ type: 'save', query, name: '  Cafe\u0301 ' });
  assert.equal(first.searches[0].name, 'Café');
  query.text = '変更';
  first.searches[0].query.text = '変更2';
  assert.equal((await demo.load()).searches[0].query.text, '窓際');
  for (const name of ['   ', 'Café', 'a'.repeat(searchNameLimit + 1)]) {
    await assert.rejects(demo.change({ type: 'save', query, name }), UserError);
  }
  assert.deepEqual(await createShortcutStore(true).load(), { searches: [], pinned: [] });
  assert.deepEqual(await device.load(), { searches: [], pinned: ['個人'] });
  await device.change({ type: 'pin', tag: '個人', pinned: false });
});

test('concurrent tabs keep independent edits, reject stale changes and clear the last entry', async () => {
  const first = createShortcutStore(false),
    second = createShortcutStore(false);
  await Promise.all([
    first.change({ type: 'save', name: 'メモ', query: { kind: 'text' } }),
    second.change({ type: 'save', name: '後で読む', query: { kind: 'articles', untagged: true } }),
    second.change({ type: 'pin', tag: '読書', pinned: true }),
    first.change({ type: 'pin', tag: '読書', pinned: true }),
  ]);
  const state = await createShortcutStore(false).load();
  assert.deepEqual(state.pinned, ['読書']);
  assert.equal(state.searches.length, 2);
  const [search, other] = state.searches;
  await assert.rejects(first.change({ type: 'rename', search, name: other.name }), UserError);
  const next = await second.change({ type: 'rename', search, name: '夜に読む' });
  assert.equal(next.searches[0].name, '夜に読む');
  assert.deepEqual(next.searches[0].query, search.query);
  await assert.rejects(first.change({ type: 'delete', search }), UserError);
  await assert.rejects(first.change({ type: 'rename', search, name: 'やり直し' }), UserError);
  await first.change({ type: 'delete', search: other });
  await second.change({ type: 'delete', search: next.searches[0] });
  assert.deepEqual(await first.load(), { searches: [], pinned: ['読書'] });
  await second.change({ type: 'pin', tag: '読書', pinned: false });
  assert.equal(await getMeta(libraryShortcutsKey), undefined);
});

test('restore keeps different names for the same search and skips repeats even after resolving a name collision', async () => {
  const store = createShortcutStore(false);
  const search = (name: string, text: string) => ({ id: name, name, query: searchCriteria({ text }) });
  await setMeta(libraryShortcutsKey, { searches: [search('旅行', '国内')], pinned: [] });
  const source = { searches: [search('旅行', '日帰り'), search('旅行 (2)', '日帰り')], pinned: [] };
  assert.deepEqual(await mergeShortcuts(source), { searches: 2, pinned: 0 });
  assert.deepEqual(await mergeShortcuts(source), { searches: 0, pinned: 0 });
  assert.deepEqual(
    (await store.load()).searches.map((s) => s.name),
    ['旅行', '旅行 (3)', '旅行 (2)'],
  );
  assert.throws(() => portableShortcuts({ searches: [search('\u0344'.repeat(42), 'test')], pinned: [] }));
  await setMeta(libraryShortcutsKey, undefined);
});

test('a damaged saved filter is never silently broadened or overwritten', async () => {
  const invalid = {
    searches: [{ id: 'a', name: '検索', query: { ...searchCriteria({ text: '窓際' }), author: {} } }],
    pinned: [],
  };
  await setMeta(libraryShortcutsKey, invalid);
  const store = createShortcutStore(false);
  await assert.rejects(store.load(), UserError);
  await assert.rejects(store.change({ type: 'pin', tag: '旅行', pinned: true }), UserError);
  assert.deepEqual(await getMeta(libraryShortcutsKey), invalid);
  await setMeta(libraryShortcutsKey, undefined);
});
