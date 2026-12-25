import assert from 'node:assert/strict';
import test from 'node:test';
import { createNote } from '../src/lib/note';
import { notificationInbox } from '../src/lib/notification-inbox';

const start = { read: [], delivered: [] };
const day = '2026-12-25';

test('既読の再表示カードが多くても、新着を通知箱の先頭に出す', async () => {
  const card = { ...(await createNote({ memo: 'メモ' })), daily: { remind: day } };
  const cards = Array.from({ length: 9 }, (_, i) => ({ ...card, id: String(i) }));
  const all = notificationInbox(cards, [], start, day);
  const last = all.keys.at(-1);
  const current = notificationInbox(cards, [], { read: all.keys.slice(0, -1), delivered: [] }, day);
  assert.equal(current.reminders[0].key, last);
  assert.deepEqual(current.fresh, [last]);
});

test('指定日から表示し、同じ日の編集や再読込で同じ通知を作らない', async () => {
  const card = { ...(await createNote({ memo: '内容は通知履歴に残さない' })), daily: { remind: day } };
  const before = notificationInbox([card], [], start, '2026-12-24');
  assert.equal(before.keys.length, 0);
  const first = notificationInbox([card], [], start, day);
  assert.equal(first.unread.length, 1);
  assert.equal(JSON.stringify(first.keys).includes(card.memo!), false);
  const next = notificationInbox(
    [{ ...card, memo: '書き換え' }],
    [],
    { read: [], delivered: first.fresh },
    day,
  );
  assert.deepEqual(next.fresh, []);
  assert.deepEqual(next.unread, first.keys);
  const read = notificationInbox([card], [], { read: first.keys, delivered: first.keys }, day);
  assert.deepEqual(read.unread, []);
  assert.equal(read.reminders[0].unread, false);
  const rescheduled = notificationInbox(
    [{ ...card, daily: { remind: '2026-12-26' } }],
    [],
    read.history,
    '2026-12-26',
  );
  assert.equal(rescheduled.fresh.length, 1);
  const trashed = notificationInbox([{ ...card, trashedAt: card.savedAt }], [], read.history, day);
  assert.deepEqual(trashed.history, start);
  assert.equal(trashed.reminders.length, 0);
});
test('あとで見るは件数だけ。承認待ちから消えた依頼の履歴を破棄し、同じ件数でも新しい依頼を区別する', async () => {
  const card = { ...(await createNote({ memo: '確認用' })), daily: { later: true as const } };
  const items = notificationInbox([card], ['first', 'first'], start, day);
  assert.equal(items.later, 1);
  assert.equal(items.fresh.length, 1);
  const current = notificationInbox([card], ['second'], { delivered: items.fresh, read: items.fresh }, day);
  assert.equal(current.fresh.length, 1);
  assert.deepEqual(current.history, start);
});
