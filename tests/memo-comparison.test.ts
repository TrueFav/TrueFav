import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import { sameMemoConflict, type PendingMemoConflict } from '../src/lib/sync-merge';
import type { Bookmark, NoteLink } from '../src/lib/types';
import { appendMemoChoices, memoComparison } from '../src/ui/memo-comparison';

const link: NoteLink = { kind: 'wiki', target: '東京', id: 'web-' + 'a'.repeat(64), followTitle: true };
const first: PendingMemoConflict = {
  id: 'memo-conflict',
  localMemo: '<img src="https://example.org/">',
  remoteMemo: '[[東京]]',
  localUpdatedAt: '2026-01-01T00:00:00Z',
  remoteUpdatedAt: '2026-01-02T00:00:00Z',
  remoteNoteLinks: [link],
  remoteDaily: { later: true, remind: '2026-01-03' },
};

test('同期の比較中は、本文が同じでも参照先や日付の指定が変われば選び直す', () => {
  assert.ok(sameMemoConflict(first, structuredClone(first)));
  assert.ok(sameMemoConflict(first, { ...first, remoteDaily: { remind: '2026-01-03', later: true } }));
  for (const change of [
    { id: 'another-note' },
    { localMemo: '' },
    { remoteMemo: '' },
    { localUpdatedAt: first.remoteUpdatedAt },
    { remoteUpdatedAt: first.localUpdatedAt },
    { remoteNoteLinks: undefined },
    { remoteNoteLinks: [{ ...link, id: 'web-' + 'b'.repeat(64) }] },
    { remoteNoteLinks: [{ ...link, followTitle: undefined }] },
    { remoteDaily: { later: true, remind: '2026-01-04' } },
    { remoteDaily: undefined },
    { remoteYoutubeChannel: '' },
    { remotePageImage: '' },
  ] satisfies Partial<PendingMemoConflict>[]) {
    assert.equal(sameMemoConflict(first, { ...first, ...change }), false, Object.keys(change)[0]);
  }
});

test('競合したメモは各画面で同じカード名、両方の日時、安全な原文を表示する', async () => {
  const win = new Window();
  const old = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const lang = currentLanguage();
  const card: Bookmark = {
    kind: 'bookmark',
    id: first.id,
    title: '旅の準備',
    url: 'https://example.org/',
    text: '',
    memo: '一覧の古い本文',
    savedAt: first.localUpdatedAt,
    updatedAt: first.localUpdatedAt,
    tags: [],
  };
  try {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: win.document });
    for (const locale of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW']) {
      setLanguage(locale);
      const notes = memoComparison(first, [card], 'pending-memo-text');
      assert.equal(notes.title, card.title);
      assert.notEqual(notes.local.label, notes.remote.label);
      assert.equal(notes.local.text.textContent, first.localMemo);
      assert.equal(notes.remote.text.textContent, first.remoteMemo);
      assert.equal(notes.local.text.tabIndex, 0);
      assert.equal(notes.local.time.textContent, new Date(first.localUpdatedAt).toLocaleString(locale));
      assert.equal(notes.remote.time.textContent, new Date(first.remoteUpdatedAt).toLocaleString(locale));
      const host = document.createElement('div');
      appendMemoChoices(host, notes, (side, label) => {
        const button = document.createElement('button');
        button.id = side;
        button.textContent = label;
        return button;
      });
      assert.equal(host.querySelector('img,a'), null);
      assert.deepEqual(
        [...host.querySelectorAll('button')].map((button) => button.id),
        ['local', 'remote'],
      );
      assert.equal(
        host.querySelector('small')?.textContent,
        notes.local.label + ' · ' + new Date(first.localUpdatedAt).toLocaleString(locale),
      );
    }
  } finally {
    if (old) Object.defineProperty(globalThis, 'document', old);
    else Reflect.deleteProperty(globalThis, 'document');
    setLanguage(lang);
    await win.happyDOM.close();
  }
});
