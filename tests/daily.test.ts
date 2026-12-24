import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dailyCounts, dailyModel, localDay, shiftDay } from '../src/lib/daily';
import type { Bookmark } from '../src/lib/types';
import { dailyText } from '../src/lib/daily-text';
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
  assert.deepEqual(a.tags, [{ name: '喫茶店', count: 7, previous: 7 }]);
  assert.equal(a.week.length, 7);
  assert.equal(a.previousCount, 7);
  assert.equal(a.discover.length, 3);
  assert.ok(a.discover.every((p) => Number(p.id) >= 7));
  assert.deepEqual(a.discover, dailyModel([...posts].reverse(), day).discover);
  const available = posts.slice(7);
  assert.notDeepEqual(a.discover, dailyModel(available, shiftDay(day, 1)).discover);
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
    }
  } finally {
    setLanguage(original);
  }
});
