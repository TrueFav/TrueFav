import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { importReceipt, type MobileReceipt } from '../src/lib/mobile-inbox';
import { saveFeedPreferences } from '../src/lib/feed-preferences';
import { captureAdapters } from '../src/integrations/capture';
import { bookmarkId } from '../src/lib/bookmark';
import { libraryRow } from '../src/lib/attachment-summary';
import { savedPageThumbnail } from '../src/lib/page-thumbnail';
import { postAuthor, recordedAuthor } from '../src/lib/post-details';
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

  test('Xの共有直後から通信も投稿者情報の書き込みもせずにリンクのIDを表示する', async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => {
      throw Error('Unexpected request');
    });
    await saveFeedPreferences({ tags: {}, lookup: true });
    await importReceipt(sample({ text: 'https://x.com/Case_Name/status/123456789?s=20' }));
    const [card] = await listRecords();
    assert.equal(postAuthor(card), '@Case_Name');
    assert.equal(card.text, '');
    assert.equal(recordedAuthor(card), '');
    assert.equal(card.authorOverride, undefined);
    const next = await importReceipt(sample({ text: '共有された本文 https://x.com/demo/status/123456790' }));
    assert.equal((await listRecords()).find((post) => post.id === next.id)?.text, '共有された本文');
    assert.equal(fetch.mock.callCount(), 0);
  });

  test('未承認の連続共有、手入力、未設定、非対応サイト、無効な連携では公開投稿を取得しない', async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => {
      throw Error('Unexpected request');
    });
    const shared = sample({ text: 'https://misskey.io/notes/shared' });
    await importReceipt(sample({ text: 'https://misskey.io/notes/default' }));
    await saveFeedPreferences({ tags: { misskey: ['読む'] }, lookup: true });
    await importReceipt(
      sample({ text: 'https://misskey.io/notes/background' }),
      undefined,
      undefined,
      undefined,
      () => false,
    );
    await assert.rejects(importReceipt({ ...shared, destination: 'review' }));
    await assert.rejects(importReceipt({ ...shared, destination: 'choose' }));
    await importReceipt(sample({ text: 'https://misskey.io/notes/edited' }), {});
    for (const text of [
      'https://other.example/notes/other',
      'https://misskey.io.example/notes/other',
      'https://misskey.io/@author',
      'https://www.misskey.io/notes/other',
      'http://misskey.io/notes/http',
      'https://www.instagram.com/p/test/',
    ])
      await importReceipt(sample({ text }));
    const adapter = captureAdapters.misskey;
    t.after(() => {
      captureAdapters.misskey = adapter;
    });
    delete captureAdapters.misskey;
    await importReceipt(shared);
    assert.equal(fetch.mock.callCount(), 0);
    const rows = await listRecords();
    assert.deepEqual(rows.find((item) => item.url.endsWith('/edited'))?.tags, ['misskey.io']);
    assert.deepEqual(rows.find((item) => item.url.endsWith('/background'))?.tags, ['読む', 'misskey.io']);
    assert.deepEqual(rows.find((item) => item.url === shared.text)?.tags, ['読む', 'misskey.io']);
  });

  test('SNSごとの既定タグは短縮URLにも適用し、本人のタグと32件の上限を守る', async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => {
      throw Error('Unexpected request');
    });
    await setMeta('settings', { domainTags: false });
    await saveFeedPreferences({
      tags: { youtube: ['動画'], seiga: ['静画'], x: ['手元', 'あとで'], misskey: ['読む'] },
      lookup: false,
    });
    const full = Array.from({ length: 32 }, (_, i) => String(i));
    const cases: [string, string[], string[]][] = [
      ['https://youtu.be/abcdefghijk', [], ['動画']],
      ['https://nico.ms/im42', [], ['静画']],
      ['https://twitter.com/abc/status/42', ['手元'], ['手元', 'あとで']],
      ['https://misskey.io/notes/off', full, full],
    ];
    for (const [text, tags, expected] of cases) {
      const receipt = sample({ text, tags });
      const result = await importReceipt(receipt);
      const row = (await listRecords()).find((item) => item.id === result.id);
      assert.deepEqual(row?.tags, expected);
      assert.equal((await importReceipt(receipt)).status, 'duplicate');
    }
    assert.equal(fetch.mock.callCount(), 0);
  });

  test('許可した公開APIに投稿IDだけ送り、手元のタイトル、メモ、タグ、URL、受付日時を保つ', async (t) => {
    const link = 'https://misskey.io/notes/post42?utm_source=secret';
    const input = sample({ text: link, title: '自分のタイトル', memo: '手元のメモ', tags: ['手動'] });
    await saveFeedPreferences({ tags: { misskey: ['分類'] }, lookup: true });
    const fetch = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
      assert.equal(url, 'https://misskey.io/api/notes/show');
      assert.equal(options.credentials, 'omit');
      assert.equal(options.redirect, 'error');
      assert.equal(options.referrerPolicy, 'no-referrer');
      assert.deepEqual(JSON.parse(String(options.body)), { noteId: 'post42' });
      return Response.json({
        id: 'post42',
        visibility: 'public',
        text: '公開本文',
        createdAt: '2026-01-01T10:00:00+09:00',
        user: { username: 'example', name: '投稿者' },
        memo: '混入不可',
        tags: ['混入不可'],
      });
    });
    const added = await importReceipt(input);
    const [saved] = await listRecords();
    assert.ok(saved.kind === 'bookmark');
    assert.equal(saved.url, link);
    assert.equal(saved.text, '公開本文');
    assert.equal(saved.title, input.title);
    assert.equal(saved.authorOverride, '投稿者');
    assert.equal(saved.postedAt, '2026-01-01T01:00:00.000Z');
    assert.equal(saved.memo, input.memo);
    assert.equal(saved.savedAt, input.receivedAt);
    assert.deepEqual(saved.tags, ['手動', '分類', 'misskey.io']);
    assert.equal(saved.social, undefined);
    assert.deepEqual(await listPending(), [saved]);
    await saveFeedPreferences({ tags: { misskey: ['変更後'] }, lookup: true });
    assert.deepEqual(await importReceipt(input), { status: 'duplicate', id: added.id });
    assert.equal(
      (await importReceipt(sample({ text: 'https://misskey.io/notes/post42' }))).status,
      'duplicate',
    );
    assert.equal((await importReceipt({ ...input, memo: '追加情報' })).status, 'conflict');
    assert.equal(fetch.mock.callCount(), 1);
    assert.deepEqual(await listRecords(), [saved]);
  });

  test('通信失敗・公開範囲の制限・取得中の許可取り消しでは共有元の情報を残す', async (t) => {
    await saveFeedPreferences({ tags: {}, lookup: true });
    const fetch = t.mock.method(globalThis, 'fetch', async (url: string) => {
      const id = url.split('/').at(-1);
      if (id === '1') throw Error('offline');
      if (id === '3') await saveFeedPreferences({ tags: {}, lookup: false });
      return Response.json({
        id,
        visibility: id === '2' ? 'private' : 'public',
        content: '<p>取得結果</p>',
        account: { acct: 'abc', display_name: '取得した名前' },
      });
    });
    for (const id of [1, 2, 3])
      await importReceipt(sample({ text: '説明 https://mastodon.social/@abc/' + id }));
    assert.equal(fetch.mock.callCount(), 3);
    for (const item of await listRecords()) {
      assert.equal(item.text, '説明');
      assert.equal(item.authorOverride, undefined);
    }
  });

  test('公開情報の取得中に別の画面で保存されたカードを上書きしない', async (t) => {
    const text = 'https://mastodon.social/@abc/42';
    await saveFeedPreferences({ tags: { mastodon: ['自動'] }, lookup: true });
    t.mock.method(globalThis, 'fetch', async () => {
      await saveBookmark({ url: text, title: '先に保存', text: '本人の本文', memo: 'メモ' }, 'new');
      return Response.json({ id: '42', visibility: 'public', content: '取得結果', account: { acct: 'abc' } });
    });
    assert.equal((await importReceipt(sample({ text }))).status, 'duplicate');
    const records = await listRecords();
    assert.equal(records.length, 1);
    assert.equal(records[0].text, '本人の本文');
    assert.equal(records[0].memo, 'メモ');
    assert.deepEqual(records[0].tags, ['mastodon.social']);
  });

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
