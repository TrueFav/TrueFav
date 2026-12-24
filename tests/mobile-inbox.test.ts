import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { importReceipt, type MobileReceipt } from '../src/lib/mobile-inbox';
import { bookmarkId } from '../src/lib/bookmark';
import { libraryRow } from '../src/lib/attachment-summary';
import { savedPageThumbnail } from '../src/lib/page-thumbnail';
import { request } from '../src/lib/indexed-db';
import { noteUrl } from '../src/lib/note-url';
import {
  listPending,
  listRecords,
  removePosts,
  saveBookmark,
  saveNote,
  setMeta,
  updateCardDetails,
  updateTrash,
} from '../src/lib/repository';
import { normalizeAttachments } from '../src/lib/attachments';
import { red, blue, alpha } from './image-fixture';

const sample = (input: Partial<MobileReceipt> = {}): MobileReceipt => ({
  receiptId: crypto.randomUUID(),
  receivedAt: '2026-01-02T03:04:05.000Z',
  ...input,
});
const url = 'https://example.com/books';

async function fresh() {
  assert.equal(indexedDB, memory);
  await request(memory.deleteDatabase('truefav'));
}

describe('モバイルの共有受信', () => {
  beforeEach(fresh);
  after(fresh);

  test('共有元の自動補完と区別し、手入力したURLそのもののタイトルを保つ', async () => {
    const input = sample({ text: url, title: url });
    assert.equal((await importReceipt(input, {})).status, 'added');
    const [item] = await listRecords();
    assert.ok(item.kind === 'bookmark');
    assert.equal(item.title, url);
  });

  test('手動の画像URLだけを採用し、再編集で指定を解除しても別端末の更新を上書きしない', async () => {
    const image = 'https://images.example.org/cover.jpg';
    const link = sample({ text: url });
    assert.equal((await importReceipt(link, { pageImage: image })).status, 'added');
    const [item] = await listRecords();
    assert.ok(item.kind === 'bookmark');
    assert.equal(savedPageThumbnail(item), image);
    assert.equal((await importReceipt(link, { pageImage: image + '?v=2' })).status, 'conflict');
    assert.equal(
      savedPageThumbnail(libraryRow({ ...item, attachments: { images: [{ data: red }] } })),
      undefined,
    );
    assert.equal(savedPageThumbnail({ ...item, pageImage: image + '?token=hidden' }), undefined);
    await updateCardDetails(item, { pageImage: '' });
    await assert.rejects(updateCardDetails(item, { pageImage: image }));
    const [cleared] = await listRecords();
    assert.ok(cleared.kind === 'bookmark');
    assert.equal(cleared.pageImage, '');
    assert.equal(savedPageThumbnail(cleared), undefined);
    const other = { ...sample({ text: url + '/b' }), pageImage: image };
    assert.equal((await importReceipt(other)).status, 'added');
    assert.ok((await listRecords()).every((row) => !savedPageThumbnail(row)));
  });

  test('Androidで圧縮された画像の色プロファイルだけを取り除き、通常の添付に戻す', async () => {
    const raw = Buffer.from(alpha, 'base64');
    const tagged = Buffer.concat([raw.subarray(0, 30), Buffer.from('ICCP\x03\0\0\0rgb\0'), raw.subarray(30)]);
    tagged[20] |= 0x20;
    tagged.writeUInt32LE(tagged.length - 8, 4);
    const encoded = tagged.toString('base64');
    assert.throws(() => normalizeAttachments({ images: [{ data: encoded }] }));
    const receipt = sample({ images: [encoded] });
    assert.equal((await importReceipt(receipt)).status, 'added');
    assert.equal((await importReceipt(receipt)).status, 'duplicate');
    assert.equal((await listRecords())[0].attachments?.images[0]?.data, alpha);
    tagged.writeUInt32LE(0, 4);
    await assert.rejects(importReceipt(sample({ images: [tagged.toString('base64')] })));
  });

  test('URLを含む文章から1件を作る。自分のメモと共有元の説明を分け、再試行では書き換えない', async () => {
    const input = sample({
      title: '絵本の店',
      text: '土曜日は営業「' + url + '」',
      memo: '  駅から徒歩で  \n',
      tags: [' 休日 ', '休日'],
      images: [red, blue],
    });
    const id = await bookmarkId(url);
    assert.deepEqual(await importReceipt(input), { status: 'added', id });
    assert.deepEqual(await importReceipt(input), { status: 'duplicate', id });
    const [item] = await listRecords();
    assert.equal(item.url, url);
    assert.equal(item.text, '土曜日は営業');
    assert.equal(item.memo, input.memo);
    assert.equal(item.savedAt, input.receivedAt);
    assert.equal(item.updatedAt, input.receivedAt);
    assert.deepEqual(item.tags, ['休日', 'example.com']);
    assert.deepEqual(item.attachments, { cover: 0, images: [{ data: red }, { data: blue }] });
    assert.deepEqual(await listPending(), [item]);
  });

  test('表記の違う同一URLの同時受信でも1件。新しい追加情報は本人の確認を待つ', async () => {
    await setMeta('settings', { domainTags: false });
    const other = url + '?utm_source=sample';
    const results = await Promise.all([
      importReceipt(sample({ text: url })),
      importReceipt(sample({ text: other })),
    ]);
    assert.deepEqual(results.map((v) => v.status).sort(), ['added', 'duplicate']);
    const id = results[0].id;
    assert.equal(results[1].id, id);
    const cards = await listRecords();
    assert.equal(cards.length, 1);
    assert.deepEqual(cards[0].tags, []);
    for (const delta of [
      { memo: 'また行きたい' },
      { text: '閉店は18時 ' + other },
      { tags: ['行きたい'] },
      { images: [red] },
      { title: '行きたい店' },
    ]) {
      assert.deepEqual(await importReceipt(sample({ text: url, ...delta })), { status: 'conflict', id });
    }
    assert.deepEqual(await listRecords(), cards);
    assert.deepEqual(await listPending(), cards);
  });

  test('ゴミ箱または完全削除されたURLへの再送では復活も上書きもしない', async () => {
    const page = await saveBookmark({ url, title: '元のタイトル', text: '', memo: '手書き' }, 'new');
    const input = sample({ text: url });
    const result = { status: 'conflict', id: page.id };
    await updateTrash([page], 'move');
    assert.deepEqual(await importReceipt(input), result);
    assert.ok((await listRecords())[0].trashedAt);
    await removePosts([page.id]);
    assert.deepEqual(await importReceipt(input), result);
    assert.ok((await listRecords())[0].deletedAt);
  });

  test('テキストのメモは受信IDで重複を防ぎ、改行と複数のURLをそのまま残す', async () => {
    const text = '  比較候補\n' + url + '\nhttps://example.net/\n';
    const input = sample({ text, memo: '価格を見る' });
    const id = await bookmarkId(noteUrl(input.receiptId));
    const results = await Promise.all([importReceipt(input), importReceipt(input)]);
    assert.deepEqual(results.map((v) => v.status).sort(), ['added', 'duplicate']);
    const [note] = await listRecords();
    assert(note.kind === 'bookmark');
    assert.equal(note.id, id);
    assert.equal(note.title, '');
    assert.equal(note.memo, text + '\n\n価格を見る');
    const edit = await saveNote({ memo: '本人が編集' }, note);
    assert.deepEqual(await importReceipt(input), { status: 'duplicate', id });
    assert.deepEqual(await listRecords(), [edit]);
    assert.equal((await importReceipt(sample({ text }))).status, 'added');
    assert.equal((await listPending()).length, 2);
  });

  test('画像だけでも通常の単独メモになり、受信元のパスやOCR、共有フラグは残さない', async () => {
    const input = {
      ...sample({ images: [red], receivedAt: '2026-01-02T03:04:05Z' }),
      ocr: '読み取った文字',
      source: 'private/path/image.png',
      share: true,
    };
    await importReceipt(input);
    const [note] = await listRecords();
    assert(note.kind === 'bookmark');
    assert.equal(note.title, '');
    assert.equal(note.url, noteUrl(input.receiptId));
    assert.equal(note.savedAt, '2026-01-02T03:04:05.000Z');
    assert.equal(note.memo, '![](image-1.webp)');
    assert.deepEqual(note.attachments, { cover: 0, images: [{ data: red, source: 'image-1.webp' }] });
    assert(!JSON.stringify(note).includes(input.ocr));
    assert(!JSON.stringify(note).includes(input.source));
    await removePosts([note.id]);
    assert.equal((await importReceipt(input)).status, 'duplicate');
    assert.ok((await listRecords())[0].deletedAt);
  });

  test('アプリ内で保存先を選ぶ共有は自動取り込みやメイン保存を拒否する', async () => {
    const pending = { ...sample({ text: 'https://example.org/private' }), destination: 'choose' };
    await assert.rejects(importReceipt(pending));
    await assert.rejects(importReceipt(pending, undefined, 'locked'));
    await assert.rejects(importReceipt({ ...pending, destination: 'unknown' }));
    await assert.rejects(importReceipt({ ...pending, destination: null }));
    await assert.rejects(importReceipt({ ...pending, destination: undefined }, undefined, 'locked'));
    assert.equal((await listRecords()).length, 0);
  });

  test('不正な入力は共有データの一部だけを登録せずに止まる', async () => {
    for (const bad of [
      { receiptId: 'invalid' },
      { receivedAt: '2026-02-30T01:00:00Z' },
      { receivedAt: '1' },
      { images: [red, { data: red, share: true }] },
      { images: [red, 'bad'] },
      { images: Array(5).fill(red) },
      { tags: [null] },
      { text: '  ', title: 'タイトルだけ' },
      { text: 'content://private/1234' },
      { text: 'https://user:password@example.com/' },
      { text: 'https://files.truefav.invalid/file' },
      { text: noteUrl(crypto.randomUUID()) },
      { text: 'あ'.repeat(100001) },
      { text: 'あ'.repeat(100000), memo: '追記' },
    ]) {
      await assert.rejects(importReceipt({ ...sample({ text: url }), ...bad }));
    }
    assert.deepEqual(await listRecords(), []);
    assert.deepEqual(await listPending(), []);
  });

  test('デモやプロファイルの切り替え中はメインを更新しない', async () => {
    for (const [key, value] of [
      ['location', { search: '?demo=1' }],
      ['history', { state: { truefavOpenProfile: 'additional' } }],
    ] as const) {
      const original = Object.getOwnPropertyDescriptor(globalThis, key);
      try {
        Object.defineProperty(globalThis, key, { configurable: true, value });
        await assert.rejects(importReceipt(sample({ text: url })), /main library/);
      } finally {
        if (original) Object.defineProperty(globalThis, key, original);
        else Reflect.deleteProperty(globalThis, key);
      }
    }
    assert.deepEqual(await listRecords(), []);
  });
});
