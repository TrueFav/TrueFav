import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  dailyCounts,
  dailyModel,
  localDay,
  nearbySaves,
  reviewDays,
  reviewPeriod,
  shiftDay,
} from '../src/lib/daily';
import type { Bookmark } from '../src/lib/types';
import { dailyText, periodLabel } from '../src/lib/daily-text';
import { homeTiles } from '../src/lib/new-tab-home';
import { currentLanguage, setLanguage } from '../src/lib/i18n';

const day = '2028-03-05';
function card(id: string, age = 0, extra: Partial<Bookmark> = {}): Bookmark {
  const savedAt = new Date(shiftDay(day, -age) + 'T12:05:00').toISOString();
  return {
    kind: 'bookmark',
    id,
    title: id,
    text: '',
    url: 'https://example.com/' + id,
    tags: [],
    savedAt,
    updatedAt: savedAt,
    ...extra,
  };
}
test('日付境界は端末の暦で決まり、うるう日と年越しを扱える', () => {
  assert.equal(shiftDay('2028-03-01', -1), '2028-02-29');
  assert.equal(shiftDay('2027-12-31', 1), '2028-01-01');
  assert.equal(localDay(new Date(2028, 2, 5, 0, 1)), day);
  const early = card('morning', 0, { savedAt: new Date(2028, 2, 5, 0, 1).toISOString() });
  assert.deepEqual(dailyModel([early], day).calendar.get(day), [early]);
});
test('続きからは明示指定だけ。ゴミ箱と削除済みを各集計から除外し、元の順序も保つ', () => {
  const fields = { later: true as const, remind: day, resume: '2028-03-01T12:00:00Z' };
  const a = card('A', 3, { daily: fields }),
    b = card('B', 0, { daily: { remind: shiftDay(day, 1) } });
  const dead = card('deleted', 12, { daily: fields, deletedAt: a.savedAt, memo: '- [ ] excluded' });
  const trash = card('trash', 3, { daily: fields, trashedAt: b.savedAt });
  const all = [dead, a, trash, b];
  const model = dailyModel(all, day);
  assert.deepEqual(dailyCounts(all, day), { due: 1, later: 1 });
  for (const set of [model.resume, model.later, model.due]) assert.deepEqual(set, [a]);
  assert.deepEqual(model.upcoming, [b]);
  assert.deepEqual(model.recent, [b, a]);
  assert.deepEqual(model.tasks, []);
  assert.deepEqual(all, [dead, a, trash, b]);
});
test('チェックはMarkdownの実際のチェック欄だけ。絵文字とCRLFの後も元の位置を使う', () => {
  const memo = [
    '🗓 旅行',
    '- [x] done',
    '- [ ] coffee',
    '1. [ ] map',
    '~~~',
    '- [ ] code',
    '~~~',
    '普通の [ ] 文字列',
  ].join('\r\n');
  const model = dailyModel([card('a', 1, { memo, daily: { journal: day } })], day);
  assert.equal(model.journal?.id, 'a');
  assert.deepEqual(
    model.tasks.map((t) => t.label),
    ['coffee', 'map'],
  );
  for (const task of model.tasks) assert.equal(memo.slice(task.offset - 1, task.offset + 2), '[ ]');
});
test('最近7日と前7日のマイタグを分離し、7日以上前のカードだけを安定して再発見する', () => {
  const posts = Array.from({ length: 16 }, (_, day) =>
    card(String(day), day, { tags: ['喫茶店', 'example.com'] }),
  );
  const a = dailyModel(posts, day);
  const review = reviewPeriod(a.recent, day, 7);
  assert.deepEqual(review.tags, [{ name: '喫茶店', count: 7, previous: 7 }]);
  assert.equal(a.week.length, 7);
  assert.deepEqual(a.week, review.current);
  assert.equal(review.previous.length, 7);
  assert.equal(a.discover.length, 3);
  assert.ok(a.discover.every((p) => Number(p.id) >= 7));
  assert.deepEqual(a.discover, dailyModel([...posts].reverse(), day).discover);
  const available = posts.slice(7);
  assert.notDeepEqual(a.discover, dailyModel(available, shiftDay(day, 1)).discover);
});
test('この頃の保存は保存日の前後3日、同じカードを除く時刻順で今日のメモの範囲を保つ', () => {
  const anchor = card('anchor', 5, { tags: ['unrelated'] });
  const date = (id: string, hours: number) =>
    card(id, 0, { savedAt: new Date(2028, 1, 29, hours).toISOString() });
  const first = date('start', -72);
  const last = date('last', 95);
  const near = date('near', 13);
  const journal = card('private', 5, { daily: { journal: '2028-02-29' } });
  const all = [
    anchor,
    date('after', 96),
    last,
    date('before', -73),
    first,
    near,
    journal,
    card('trash', 4, { trashedAt: anchor.savedAt }),
    card('deleted', 5, { deletedAt: anchor.savedAt }),
    card('purged', 6, { purged: true }),
  ];
  assert.deepEqual(nearbySaves(anchor, all), {
    from: '2028-02-26',
    to: '2028-03-03',
    cards: [near, last, first],
  });
  assert.deepEqual(nearbySaves(anchor, all, 'only').cards, [journal]);
  assert.deepEqual(nearbySaves(anchor, all, 'include').cards, [journal, near, last, first]);
  assert.deepEqual(nearbySaves(anchor, [anchor]).cards, []);
});

test('再発見は日替わりも手動送りも重複を最小限にし、全候補を巡回する', () => {
  for (let size = 0; size <= 24; size++) {
    const cards = Array.from({ length: size }, (_, index) => card(String(index), index + 8));
    const model = dailyModel(cards, day);
    const tomorrow = dailyModel(cards, shiftDay(day, 1), ['discover']);
    const count = Math.min(3, size);
    const overlap = Math.max(0, count * 2 - size);
    assert.equal(new Set(model.discover).size, count);
    assert.equal(model.discover.filter((p) => tomorrow.discover.includes(p)).length, overlap);
    assert.equal(!!model.nextDiscovery, size > 3);
    const seen = new Set(model.discover);
    let prev = model.discover;
    for (let batch = 1; batch < Math.ceil(size / 3); batch++) {
      const next = model.nextDiscovery!(batch);
      assert.equal(prev.filter((p) => next.includes(p)).length, overlap);
      for (const post of next) seen.add(post);
      prev = next;
    }
    assert.equal(seen.size, size);
    if (size >= 6) {
      const grown = dailyModel([...cards, card('new', 6)], shiftDay(day, 1));
      assert(!model.discover.some((p) => grown.discover.includes(p)));
    }
  }
});
test('再発見を切り替えても新しいタブや別のボードの3枚は変わらない', () => {
  const input = Array.from({ length: 9 }, (_, index) =>
    card(String(index), 10, {
      savedAt: '2020-01-01T00:00:00Z',
      memo: 'private',
    }),
  );
  const board = dailyModel(input);
  const [tile] = homeTiles(input, ['discover']);
  assert.deepEqual(
    tile.labels,
    board.discover.map((p) => p.id),
  );
  assert.notDeepEqual(board.nextDiscovery!(1), board.discover);
  assert.deepEqual(homeTiles(input, ['discover']), [tile]);
  assert.deepEqual(dailyModel(input.reverse()).discover, board.discover);
});

test('7・30・365日ごとに前期間との増減を比較し、消えたタグも残す。未来と削除は除く', () => {
  for (const days of reviewDays) {
    const current = card('now', 0, { tags: ['new', 'new', 'example.com'] });
    const oldest = card('oldest', days - 1, { tags: ['old'] });
    const before = card('prior', days, { tags: ['gone', 'old', 'example.com'] });
    const last = card('last', 2 * days - 1, { tags: ['old'] });
    const items = [
      current,
      oldest,
      before,
      last,
      card('outside', 2 * days),
      card('future', -1),
      card('removed', 1, { purged: true }),
    ];
    const review = reviewPeriod(items, day, days);
    assert.deepEqual(review.current, [current, oldest]);
    assert.deepEqual(review.previous, [before, last]);
    assert.deepEqual(review.tags, [
      { name: 'old', count: 1, previous: 2 },
      { name: 'new', count: 1, previous: 0 },
      { name: 'gone', count: 0, previous: 1 },
    ]);
    assert.equal(review.from, shiftDay(day, 1 - days));
    assert.equal(review.prior, shiftDay(day, 1 - 2 * days));
    assert.deepEqual(dailyModel(items, day, ['week']).week, reviewPeriod(items, day, 7).current);
  }
});

test('今週のまとめはタグを読まず、続きからだけのときは週の一覧も作らない', () => {
  const entry = card('week');
  Object.defineProperty(entry, 'tags', { get: () => assert.fail('タグの集計は振り返りだけ') });
  assert.deepEqual(dailyModel([entry], day, ['week']).week, [entry]);
  assert.deepEqual(dailyModel([entry], day, ['resume']).week, []);
});

test('見出しの5言語切替は初期化後にも効く', () => {
  const original = currentLanguage();
  try {
    for (const [locale, title] of Object.entries({
      ja: '今日',
      en: 'Today',
      ko: '오늘',
      'zh-CN': '今天',
      'zh-TW': '今天',
    })) {
      setLanguage(locale);
      assert.equal(dailyText('today'), title);
      if (locale !== 'en') {
        assert.notEqual(dailyText('cards'), 'Cards');
        assert.notEqual(dailyText('tags'), 'Tags');
      }
      assert.ok(periodLabel(365, true).includes('365'));
      assert.ok(periodLabel(30).includes('30'));
      assert.ok(dailyText('another').includes('3'));
      if (locale !== 'en') assert.notEqual(dailyText('nearby'), 'Saved around this time');
    }
  } finally {
    setLanguage(original);
  }
});
