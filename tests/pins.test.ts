import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addPins,
  arrangePins,
  changeMark,
  pinnedIds,
  parsePinState,
  mergePins,
  type PinState,
} from '../src/lib/pin-state';
import {
  importPins,
  listCardPins,
  listTagPins,
  mergePinState,
  readPinState,
  reorderPins,
  setCardPin,
  onPinsChanged,
} from '../src/lib/pins';
import { createShortcutStore } from '../src/lib/library-shortcuts';
import { saveNote, removePosts, listRecords, listPending, updateTrash } from '../src/lib/repository';

test('部分的な並べ替えでは絞り込みで見えないピンを動かさない', () => {
  const before = addPins([], ['a', 'b', 'c', 'd'], 'last', true);
  const after = arrangePins(before, ['c', 'a']);
  assert.deepEqual(pinnedIds(after), ['c', 'b', 'a', 'd']);
  assert.equal(after[1], before[1]);
  assert.equal(after[3], before[3]);
  assert.throws(() => arrangePins(before, ['a', 'b', 'b']));
  assert.throws(() => arrangePins(before, ['a', 'missing']));
  const links = addPins(after, ['d', 'e', 'b', 'e', 'f'], 'last', true);
  assert.deepEqual(pinnedIds(links), ['c', 'b', 'a', 'd', 'e', 'f']);
  assert.deepEqual(links.slice(0, 4), after);
});
test('二台の異なる変更を統合。同時刻は解除優先。並べ替えは同順位を解消', () => {
  const a: PinState = {
    version: 1,
    cards: [
      { id: 'a', at: 8, order: 2 },
      { id: 'c', at: 6, order: 3 },
    ],
    tags: [],
  };
  const b: PinState = {
    version: 1,
    cards: [
      { id: 'b', at: 9, order: 2 },
      { id: 'c', at: 6, order: 0 },
    ],
    tags: [{ id: '本', at: 1, order: 9 }],
  };
  const merged = mergePins(a, b);
  assert.deepEqual(merged, mergePins(b, a));
  assert.deepEqual(merged, mergePins(merged, b));
  assert.deepEqual(pinnedIds(merged.cards), ['a', 'b']);
  assert.deepEqual(pinnedIds(arrangePins(merged.cards, ['b', 'a'])), ['b', 'a']);
  for (const invalid of [
    { ...a, searches: [] },
    { ...b, version: 2 },
    { ...a, cards: [a.cards[0], a.cards[0]] },
    { ...a, tags: [{ id: ' ', at: 1, order: 1 }] },
    { ...a, cards: [{ ...a.cards[0], order: -1 }] },
    { ...b, cards: [{ ...b.cards[0], url: 'https://example.com' }] },
  ])
    assert.throws(() => parsePinState(invalid));
});
test('異なる端末で解除と並べ替えが重なっても、明示的に再度ピン留めするまで復活しない', () => {
  const initial = addPins([], ['a', 'b', 'c'], 'first', true);
  const moved = arrangePins(initial, ['b', 'a']);
  const removed = [changeMark('a', 0, initial[0], 2), ...initial.slice(1)];
  const state = (marks: PinState['cards']) => parsePinState({ version: 1, cards: marks, tags: marks });
  const merged = mergePins(state(removed), state(moved));
  assert.deepEqual(merged, mergePins(state(moved), state(removed)));
  assert.deepEqual(pinnedIds(merged.cards), ['b', 'c']);
  assert.deepEqual(pinnedIds(merged.tags), ['b', 'c']);
  const again = state(addPins(removed, ['a'], 'first'));
  assert.deepEqual(pinnedIds(mergePins(merged, again).cards), ['a', 'b', 'c']);
  const twice = arrangePins(moved, ['a', 'b']);
  assert.deepEqual(mergePins(state(twice), state(moved)), state(twice));
  assert.throws(() => state([{ id: 'a', at: 1, order: 0, movedAt: 3 }]));
  assert.throws(() => state([{ id: 'a', at: 2, order: 1, movedAt: 1 }]));
});
test('復元とクラウドでピンとタグだけを変更し、カード・送信待ち・検索条件を維持する', async (t) => {
  const cards = await Promise.all(['赤', '青', '緑'].map((memo) => saveNote({ memo })));
  const [a, b, c] = cards.map((item) => item.id);
  const store = createShortcutStore(false);
  const tagA = 'ピン試験A',
    tagB = 'ピン試験B';
  const signal: boolean[] = [];
  const stop = onPinsChanged((received) => signal.push(!!received));
  t.after(async () => {
    stop();
    for (const tag of [tagA, tagB]) await store.change({ type: 'pin', tag, pinned: false });
    await removePosts([a, b, c]);
  });
  await updateTrash([cards[2]], 'move');
  const original = await listRecords(),
    pending = await listPending(),
    before = await store.load();
  await setCardPin(a, true);
  assert.deepEqual(await importPins([b, a, b, c, 'missing'], [tagA, tagB, tagA]), { cards: 1, tags: 2 });
  assert.deepEqual(await importPins([b, a], [tagA]), { cards: 0, tags: 0 });
  await reorderPins('tag', [tagB, tagA]);
  await reorderPins('card', [b, a]);
  assert.deepEqual(
    (await listTagPins()).filter((x) => [tagA, tagB].includes(x)),
    [tagB, tagA],
  );
  assert.deepEqual(
    (await listCardPins()).filter((x) => [a, b, c].includes(x)),
    [b, a],
  );
  const snapshot = await readPinState();
  await setCardPin(b, false);
  await store.change({ type: 'pin', tag: tagA, pinned: false });
  await mergePinState(snapshot);
  assert(!(await listCardPins()).includes(b));
  assert(!(await listTagPins()).includes(tagA));
  const changed = await readPinState();
  const mark = changed.tags.find((m) => m.id === tagB)!;
  changed.tags[changed.tags.indexOf(mark)] = changeMark(tagB, 0, mark);
  assert(await mergePinState(changed));
  assert.equal(signal.at(-1), true);
  assert(!(await store.load()).pinned.includes(tagB));
  assert.equal(await mergePinState(changed), false);
  assert.deepEqual((await store.load()).searches, before.searches);
  assert.deepEqual(await listRecords(), original);
  assert.deepEqual(await listPending(), pending);
});
