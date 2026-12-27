import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Remote } from 'remotestoragejs/release/types/remote';
import { request } from '../src/lib/indexed-db';
import { backupBlob, restoreBackup, writeBackup } from '../src/lib/backup';
import {
  createPreferenceStore,
  parseAppearances,
  combineAppearances,
  readAppearances,
} from '../src/lib/library-preferences';
import { createShortcutStore } from '../src/lib/library-shortcuts';
import { parseSearches, readSearchState, combineSearches } from '../src/lib/saved-search-sync';
import { appearanceFile, pinDirectory, pinFile, searchFile } from '../src/lib/pin-path';
import { PinSync } from '../src/lib/pin-sync';

async function reset() {
  assert.equal(indexedDB, memory);
  await request(memory.deleteDatabase('truefav'));
}
async function example(t: TestContext) {
  await reset();
  t.after(reset);
  const files = new Map<string, { revision: string; body: string }>();
  const calls: string[] = [];
  const hooks: { beforeRead?: (name: string) => Promise<void> } = {};
  let version = 0;
  const store: Pick<Remote, 'get' | 'put'> = {
    async get(path) {
      assert(path.startsWith(pinDirectory));
      const name = path.slice(pinDirectory.length);
      if (!name) {
        const body = Object.fromEntries([...files].map(([key, file]) => [key, { ETag: file.revision }]));
        return { statusCode: 200, body };
      }
      calls.push('get ' + name);
      await hooks.beforeRead?.(name);
      const file = files.get(name);
      assert(file);
      return { statusCode: 200, ...file };
    },
    async put(path, text, type, condition) {
      assert.equal(type, 'application/json');
      assert(typeof text === 'string');
      const name = path.slice(pinDirectory.length);
      const old = files.get(name);
      assert.deepEqual(condition, old ? { ifMatch: old.revision } : { ifNoneMatch: '*' });
      calls.push('put ' + name);
      const revision = 'r' + ++version;
      files.set(name, { body: text, revision });
      return { statusCode: 200, revision };
    },
  };
  return { files, calls, hooks, run: () => new PinSync().sync(store, files.size > 0, () => {}) };
}
const settings = createPreferenceStore(false);
const shortcuts = createShortcutStore(false);

test('デモ・端末を分けてタグの色・アイコン・表示形式を部分更新。旧端末では未知の形式も設定だけ残す', async (t) => {
  await example(t);
  const demo = createPreferenceStore(true);
  await demo.setTag('旅行', { color: '#ff6633', icon: 'pin', layout: 'custom-grid' });
  const updated = await demo.setTag('旅行', { color: undefined, icon: 'heart' });
  assert.deepEqual(updated.tags.get('旅行'), { icon: 'heart', layout: 'custom-grid' });
  await demo.setOrder(['散歩', '旅行']);
  const snapshot = await demo.load();
  snapshot.tags.clear();
  snapshot.order.pop();
  assert.deepEqual((await demo.load()).order, ['散歩', '旅行']);
  assert.equal((await demo.load()).tags.size, 1);
  assert.equal((await settings.load()).tags.size, 0);
  await assert.rejects(demo.setOrder(['重複', '重複']));
  await assert.rejects(demo.setTag('旅行', { color: 'red;url(a)' }));
  await assert.rejects(demo.setTag('旅行', { icon: 'not-an-icon' }));
  await assert.rejects(demo.setTag('旅行', { layout: '../gallery' }));
  await assert.rejects(demo.setTag('旅行', { size: 320 } as never));
  await Promise.all([
    settings.setTag('旅行', { color: '#334455' }),
    settings.setTag('旅行', { layout: 'gallery' }),
  ]);
  assert.deepEqual((await settings.load()).tags.get('旅行'), { color: '#334455', layout: 'gallery' });
});

test('ピン・タグの設定・保存した検索を分け、同意のない端末では検索ファイルを読まずに同期する', async (t) => {
  const cloud = await example(t);
  await shortcuts.change({
    type: 'save',
    name: '個人の検索',
    query: { text: '個人用の語句' },
    layout: 'gallery',
  });
  await settings.setOrder(['旅', '本']);
  await settings.setTag('本', { icon: 'bookmark' });
  await shortcuts.change({ type: 'pin', tag: '旅', pinned: true });
  assert.equal(await readSearchState(), undefined);
  await cloud.run();
  assert.deepEqual([...cloud.files.keys()], [pinFile, appearanceFile]);
  for (const { body } of cloud.files.values()) assert.doesNotMatch(body, /個人|gallery|syncSearches/);
  await settings.setSyncSearches(true);
  await cloud.run();
  assert.match(cloud.files.get(searchFile)!.body, /個人用の語句/);
  await reset();
  cloud.calls.length = 0;
  await cloud.run();
  assert(!cloud.calls.some((s) => s.endsWith(searchFile)));
  assert.deepEqual((await settings.load()).order, ['旅', '本']);
  assert.deepEqual((await shortcuts.load()).searches, []);
  await settings.setSyncSearches(true);
  cloud.hooks.beforeRead = async (name) => {
    if (name === searchFile) await settings.setSyncSearches(false);
  };
  await cloud.run();
  assert.deepEqual((await shortcuts.load()).searches, []);
  cloud.hooks.beforeRead = undefined;
  await settings.setSyncSearches(true);
  await cloud.run();
  const search = (await shortcuts.load()).searches[0];
  assert.equal(search.layout, 'gallery');
  const edited = await shortcuts.change({ type: 'layout', search, layout: 'compact' });
  assert.equal(edited.searches[0].id, search.id);
  await cloud.run();
  const old = await readSearchState();
  await shortcuts.change({ type: 'delete', search: edited.searches[0] });
  await cloud.run();
  assert.doesNotMatch(cloud.files.get(searchFile)!.body, /個人/);
  const removed = await readSearchState();
  assert.deepEqual(combineSearches(old!, removed!), removed);
});

test('同名の検索は枝番付きで残し、見た目のリセットを含めて順序によらず収束する', async (t) => {
  await example(t);
  const search = (await shortcuts.change({ type: 'save', name: '行きたい', query: { text: '温泉' } }))
    .searches[0];
  const make = (id: string) =>
    parseSearches({ version: 1, entries: [{ id, at: 2, search: { ...search, id } }] });
  const a = make('a'),
    b = make('b');
  const merged = combineSearches(a, b);
  assert.deepEqual(merged, combineSearches(b, a));
  assert.deepEqual(
    merged.entries.map((row) => row.search!.name),
    ['行きたい', '行きたい (2)'],
  );
  assert.throws(() => parseSearches({ version: 1, entries: [...a.entries, ...a.entries] }));
  assert.throws(() => parseAppearances({ version: 1, tags: [], syncSearches: true }));
  await settings.setTag('旅行', { layout: 'moodboard' });
  const previous = await readAppearances();
  await settings.setTag('旅行', { layout: undefined });
  const cleared = await readAppearances();
  assert.doesNotMatch(JSON.stringify(cleared), /旅行/);
  assert.deepEqual(combineAppearances(previous, cleared), cleared);
  assert.deepEqual(combineAppearances(cleared, previous), cleared);
});

test('使わなくなったタグの名前を表示設定と並び順から外し、古い端末からの再登録を防ぐ', async (t) => {
  const cloud = await example(t);
  await settings.setTag('private-name', { icon: 'heart' });
  await settings.setOrder(['private-name', '残す']);
  await cloud.run();
  const previous = await readAppearances();
  const cleared = await settings.forgetTags(['private-name']);
  assert.equal(cleared.tags.size, 0);
  assert.deepEqual(cleared.order, ['残す']);
  await cloud.run();
  const after = await readAppearances();
  assert.deepEqual(combineAppearances(previous, after), after);
  assert.doesNotMatch(cloud.files.get(appearanceFile)!.body, /private-name/);
  assert.doesNotMatch(await (await backupBlob()).file.text(), /private-name/);
});

test('バックアップは見た目と任意の検索を復元し、同意は移さず、AI共有にはどちらも含めない', async (t) => {
  const cloud = await example(t);
  await settings.setTag('内緒', { color: '#aaaabb', icon: 'pin' });
  await settings.setOrder(['内緒', '散歩']);
  await settings.setSyncSearches(true);
  await shortcuts.change({ type: 'save', name: '語句', query: { text: '専用のメモ' }, layout: 'gallery' });
  const { file } = await backupBlob(undefined, undefined, { includeShortcuts: true });
  await cloud.run();
  const plain = await backupBlob();
  assert.doesNotMatch(await plain.file.text(), /語句|専用のメモ|syncSearches/);
  const parts: Blob[] = [];
  await writeBackup(
    async (part) => {
      parts.push(part);
    },
    undefined,
    undefined,
    'empty',
    { includeShortcuts: true },
  );
  assert.doesNotMatch(await new Blob(parts).text(), /内緒|appearance|語句|syncSearches/);
  await reset();
  await restoreBackup(file);
  const restored = await settings.load();
  assert.equal(restored.syncSearches, false);
  assert.deepEqual(restored.order, ['内緒', '散歩']);
  assert.equal(restored.tags.get('内緒')?.icon, 'pin');
  assert.equal((await shortcuts.load()).searches[0].layout, 'gallery');
  await settings.setSyncSearches(true);
  await cloud.run();
  const after = (await shortcuts.load()).searches;
  assert.equal(after.length, 1);
  assert.equal(after[0].layout, 'gallery');
  await settings.setTag('内緒', { icon: 'heart' });
  await restoreBackup(file);
  assert.equal((await settings.load()).tags.get('内緒')?.icon, 'heart');
  await settings.setSyncSearches(false);
  await shortcuts.change({ type: 'delete', search: after[0] });
  await cloud.run();
  assert.match(cloud.files.get(searchFile)!.body, /専用のメモ/);
  await settings.setSyncSearches(true);
  await cloud.run();
  assert.deepEqual((await shortcuts.load()).searches, []);
  assert.doesNotMatch(cloud.files.get(searchFile)!.body, /専用のメモ/);
});
