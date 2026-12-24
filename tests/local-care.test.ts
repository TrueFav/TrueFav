import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { request } from '../src/lib/indexed-db';
import { changeMemoDraft, draftKey, listDrafts } from '../src/lib/memo-drafts';
import { deviceCheck, offlineCards } from '../src/lib/local-care';
import { localLabel } from '../src/lib/local-care-labels';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import {
  changeReadingCopy,
  readReadingCopy,
  readingInventory,
  removeReadingCopies,
} from '../src/lib/reading-copy';
import {
  listRecords,
  markAllPending,
  markSynced,
  pendingIds,
  saveBookmark,
  saveNote,
  setMeta,
  updateTrash,
} from '../src/lib/repository';
import { attached, red } from './image-fixture';

async function clear() {
  assert.equal(indexedDB, memory);
  await request(memory.deleteDatabase('truefav'));
  await request(memory.deleteDatabase('truefav-recovery'));
}

describe('端末にだけあるデータの管理', () => {
  beforeEach(clear);
  afterEach(clear);

  test('期限切れの下書きは数えず、期限なしの旧版、添付画像、編集中の別画面の変更を守る', async () => {
    await setMeta(draftKey('new-link'), { revision: 'expired', memo: '期限切れ', expires: Date.now() - 1 });
    await setMeta(draftKey('new-note'), { revision: 'old', memo: '旧版' });
    const card = await saveNote({ memo: 'カード' });
    const target = `card:${card.id}` as const;
    await changeMemoDraft(target, undefined, {
      revision: 'first',
      memo: 'あ'.repeat(500),
      attachments: attached(),
    });
    const rows = await listDrafts();
    assert.deepEqual(
      rows.map((row) => row.target),
      [target, 'new-note'],
    );
    assert.equal(rows[0].excerpt.length, 160);
    assert.equal(rows[1].expires, undefined);
    assert.doesNotMatch(JSON.stringify(rows), /UklG/);
    await changeMemoDraft(target, 'first', { revision: 'second', memo: '更新' });
    await assert.rejects(changeMemoDraft(target, rows[0].revision));
    assert.equal((await listDrafts())[0].excerpt, '更新');
    await changeMemoDraft(target, 'second');
    assert.equal((await listDrafts()).length, 1);
  });

  test('機種変更の前に照合と変更を区別し、同期オフでは未送信の表示を出さない', async () => {
    const first = await saveNote({ memo: '照合' });
    await markSynced(first.id, first.updatedAt);
    await markAllPending();
    await saveNote({ memo: '新規' });
    await changeMemoDraft('new-link', undefined, { memo: '書きかけ', revision: 'one' });
    const card = await saveBookmark({ url: 'https://test.example/check', title: '控え', text: '' });
    await changeReadingCopy(card, undefined, { article: { text: '控えの本文', truncated: false } });
    assert.equal((await deviceCheck({ status: 'local' })).pending, undefined);
    const info = await deviceCheck({ status: 'connected', provider: 'dropbox' });
    assert.deepEqual(info.pending, { rechecks: 1, changes: 2 });
    assert.equal(info.drafts, 1);
    assert.equal(info.copies, 1);
    assert.equal(info.unsyncedProfiles, 0);
    assert.doesNotMatch(JSON.stringify(info), /控えの本文|書きかけ/);
  });

  test('URLだけのカードを除き、保存した記事・メモ・画像と端末限定の控えを区別する', async () => {
    const url = 'https://reading.example/';
    const article = { text: '読める記事本文', truncated: false };
    const online = await saveBookmark({ url: url + 'online', title: 'URLのみ', text: '' });
    const book = await saveBookmark({ url: url + 'article', title: '記事', text: '' }, 'new', article);
    const note = await saveNote({ memo: 'メモ', attachments: attached() });
    const offline = await saveBookmark({ url: url + 'offline', title: '控え', text: '' });
    await changeReadingCopy(offline, undefined, { article });
    const rows = await offlineCards(await listRecords());
    assert.equal(rows.length, 3);
    assert(!rows.find((row) => row.card.id === online.id));
    assert(rows.find((row) => row.card.id === note.id && row.image && row.note));
    assert(rows.find((row) => row.card.id === book.id && row.article && !row.copy));
    assert(rows.find((row) => row.card.id === offline.id && row.article && row.copy));
    await updateTrash([offline], 'move');
    assert.equal((await offlineCards(await listRecords())).length, 2);
  });

  test('控えの一括削除は他の画面で内容が変わると全件中止し、カードと同期対象は変えない', async () => {
    const url = 'https://cleanup.example/';
    const records = [];
    for (let i = 0; i < 15; i++) {
      const card = await saveBookmark({ url: url + i, title: '控え ' + i, text: '' });
      await changeReadingCopy(card, undefined, { article: { text: '記事'.repeat(i + 1), truncated: false } });
      records.push(card);
    }
    const before = await listRecords();
    const queue = await pendingIds();
    const copies = await readingInventory(records);
    assert.equal(copies.size, records.length);
    const last = records.at(-1)!;
    assert(copies.get(last.id)!.bytes > 0);
    await changeReadingCopy(last, copies.get(last.id)!.revision, {
      image: { url: url + 'cover.webp', data: red },
    });
    await assert.rejects(removeReadingCopies([...copies.values()]));
    assert((await readReadingCopy(records[0]))?.article);
    assert((await readReadingCopy(last))?.image);
    const fresh = await readingInventory(records);
    await removeReadingCopies([...fresh.values()]);
    assert.equal((await readingInventory(records)).size, 0);
    assert.deepEqual(await listRecords(), before);
    assert.deepEqual(await pendingIds(), queue);
  });

  test('端末内管理のボタンと注意文を5言語で提供する', () => {
    const before = currentLanguage();
    try {
      const texts = () => Object.values(localLabel).map((fn) => fn(1, 2));
      setLanguage('en');
      const english = texts();
      for (const lang of ['ja', 'ko', 'zh-CN', 'zh-TW']) {
        setLanguage(lang);
        texts().forEach((label, index) => {
          assert(label && label !== english[index], lang + ' ' + label);
          assert.doesNotMatch(label, /\{\d+\}/);
        });
      }
    } finally {
      setLanguage(before);
    }
  });
});
