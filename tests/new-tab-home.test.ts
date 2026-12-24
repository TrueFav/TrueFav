import assert from 'node:assert/strict';
import test from 'node:test';
import { localDay } from '../src/lib/daily';
import { allowedHomeSection, homeTiles, newTabHome } from '../src/lib/new-tab-home';
import { homeKey, homeOrder, homeOrderKey, homeSections, searchOnlyKey } from '../src/lib/new-tab-layout';
import { newTabPins } from '../src/lib/new-tab-pins';
import { newTabKey, newTabUnifiedKey } from '../src/lib/side-panel';
import type { Bookmark } from '../src/lib/types';

const now = new Date().toISOString();
const testCard: Bookmark = {
  kind: 'bookmark',
  id: 'private-id',
  url: 'https://example.org/private-link',
  savedAt: now,
  updatedAt: now,
  tags: ['private-tag'],
  title: '買い物',
  text: 'private-description',
  memo: 'private-note\n- [ ] りんごを買う\n- [x] 完了',
  daily: { journal: localDay(), later: true, resume: now, remind: localDay() },
};
function fixture(settings: Record<string, unknown>) {
  return { storage: { local: { get: async () => ({ ...settings }) } } } as unknown as typeof chrome;
}
test('New Tabの追加項目は初期オフ。ピン・検索の許可や順序だけではカードを読まない', async () => {
  const api = fixture({
    [newTabKey]: true,
    [newTabUnifiedKey]: true,
    [homeOrderKey]: homeSections,
    [homeKey('tasks')]: 'true',
  });
  assert.deepEqual(await newTabHome(api, async () => assert.fail()), {
    searchOnly: false,
    blocks: [{ section: 'pins' }],
  });
  for (const key of [...homeSections, 'pins', '__proto__', null, {}])
    assert.equal(await allowedHomeSection(api, key), undefined);
  assert.deepEqual(homeOrder([null, 'tasks', 'tasks', 'unknown', 'pins', 'week']), [
    'tasks',
    'pins',
    'week',
    'journal',
    'later',
    'resume',
    'reminders',
    'discover',
  ]);
});

test('表示を許可した範囲だけを並べる。タスク名は個別にオンにするまで返さない', async () => {
  const settings: Record<string, unknown> = {
    [homeKey('journal')]: true,
    [homeKey('later')]: true,
    [homeOrderKey]: ['later', 'pins', 'tasks'],
  };
  const api = fixture(settings);
  const read = async () => [testCard];
  const report = await newTabHome(api, read);
  assert.deepEqual(report.blocks, [
    { section: 'later', count: 1, labels: ['買い物'] },
    { section: 'pins' },
    { section: 'journal', count: 1, labels: [] },
  ]);
  assert.doesNotMatch(JSON.stringify(report), /private|りんご|完了/);
  assert.equal(await allowedHomeSection(api, 'journal'), 'journal');
  assert.equal(await allowedHomeSection(api, 'tasks'), undefined);
  settings[homeKey('tasks')] = true;
  assert.deepEqual((await newTabHome(api, read)).blocks[2], {
    section: 'tasks',
    count: 1,
    labels: ['りんごを買う'],
  });
  const changed = await newTabHome(api, async () => {
    settings[homeKey('tasks')] = false;
    settings[homeKey('week')] = true;
    return read();
  });
  assert.deepEqual(changed, report, '読み込み途中に許可を外した項目と、新たに許可した項目を応答に入れない');
});

test('検索欄だけのときは表示の許可が残っていてもピン・ホームの情報を渡さない', async () => {
  const settings = {
    [newTabKey]: true,
    [newTabUnifiedKey]: true,
    [homeKey('resume')]: true,
    [searchOnlyKey]: true,
  };
  const api = fixture(settings);
  assert.deepEqual(await newTabHome(api, async () => assert.fail()), { searchOnly: true, blocks: [] });
  assert.deepEqual(await newTabPins(api, true), { enabled: false, links: [] });
  assert.equal(await allowedHomeSection(api, 'resume'), undefined);
  settings[searchOnlyKey] = false;
  assert.deepEqual(
    await newTabHome(api, async () => {
      settings[searchOnlyKey] = true;
      return [testCard];
    }),
    { searchOnly: true, blocks: [] },
  );
});

test('New Tab用データからファイル・削除済みカードを除き、無題の場合でも本文で補わない', () => {
  const excluded = [
    { ...testCard, file: { name: 'private.pdf', size: 5, modified: 1 } },
    { ...testCard, trashedAt: now },
    { ...testCard, deletedAt: now },
    { ...testCard, purged: true as const },
  ];
  const items = homeTiles([{ ...testCard, title: '', memo: 'private' }, ...excluded], homeSections);
  assert.doesNotMatch(JSON.stringify(items), /private|りんご|買い物/);
  for (const { section, count, labels } of items) {
    assert.deepEqual(labels, []);
    assert.equal(count, section === 'tasks' || section === 'discover' ? 0 : 1, section);
  }
  const cards = Array.from({ length: 6 }, (_, i) => ({ ...testCard, id: String(i), title: 'x'.repeat(200) }));
  const [later, tasks] = homeTiles(cards, ['later', 'tasks']);
  assert.deepEqual(
    later.labels.map((s) => s.length),
    [120, 120, 120],
  );
  assert.equal(tasks.labels.length, 3);
  assert.equal(tasks.count, 6);
});
