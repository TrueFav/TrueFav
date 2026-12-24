import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeReadingCopy, readReadingCopy, savedPreview } from '../src/lib/reading-copy';
import { fetchReadingImage, ReadingImageError } from '../src/lib/reading-image';
import { listPending, listRecords, removePosts, saveBookmark, updateTrash } from '../src/lib/repository';
import { canReadPage } from '../src/lib/page-read-access';
import type { Bookmark } from '../src/lib/types';
import { red } from './image-fixture';

const url = 'https://reading.example.org/news';
const preview = 'https://images.example.org/cover.webp';
const image = { url: preview, data: red };
const article = { text: 'offline text', truncated: false };
const access = { web: true, linked: false, x: false, phixiv: false };

test('オフライン指定はカードと同期キューを変えず、解除・競合・ゴミ箱・完全削除を区別する', async (t) => {
  const { id } = await saveBookmark({ url, title: 'Reading', text: '' });
  t.after(() => removePosts([id]));
  const pending = await listPending();
  const current = async () => (await listRecords()).find((card) => card.id === id)!;
  const card = await current();
  assert.equal(await savedPreview(card, [preview]), undefined);
  const text = await changeReadingCopy(card, undefined, { article });
  const copy = await changeReadingCopy(card, text?.revision, { image });
  assert.deepEqual((await readReadingCopy(card))?.article, article);
  assert.equal(await savedPreview(card, [preview]), 'data:image/webp;base64,' + red);
  assert.equal(await savedPreview(card, ['https://images.example.org/other.webp']), undefined);
  assert.equal(await readReadingCopy({ ...card, savedAt: '2021-01-01T00:00:00Z' }), undefined);
  assert.deepEqual(await listPending(), pending);
  assert.deepEqual(await current(), card);
  await assert.rejects(changeReadingCopy(card, text?.revision));
  await changeReadingCopy(card, copy?.revision);
  assert.equal(await readReadingCopy(card), undefined);
  await assert.rejects(changeReadingCopy(card, copy?.revision, { image }));
  await assert.rejects(changeReadingCopy(card, undefined, { image: { ...image, data: 'invalid' } }));
  await assert.rejects(
    changeReadingCopy(card, undefined, { article: { ...article, text: 'a'.repeat(50_001) } }),
  );
  await changeReadingCopy(card, undefined, { image });
  await updateTrash([card], 'move');
  assert.equal(await readReadingCopy(await current()), undefined);
  await updateTrash([await current()], 'restore');
  assert.deepEqual((await readReadingCopy(await current()))?.image, image);
  await removePosts([id]);
  assert.equal(await readReadingCopy(card), undefined);
  await assert.rejects(changeReadingCopy(card, undefined, { article }));
});

test('オフライン画像は許可した候補1枚だけを匿名で取得し、転送や大きすぎる画像を拒否する', async (t) => {
  const card: Bookmark = {
    id: 'sample',
    kind: 'bookmark',
    title: 'Reading',
    url,
    pageImage: preview,
    text: '',
    tags: [],
    savedAt: '2026-01-01',
    updatedAt: '2026-01-01',
  };
  const controller = new AbortController();
  const get = (source = preview, allowed = access) =>
    fetchReadingImage(card, allowed, source, controller.signal);
  let reply = () => new Response('webp', { headers: { 'content-type': 'image/webp' } });
  const fetch = t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    assert.equal(input, preview);
    assert.equal(init.credentials, 'omit');
    assert.equal(init.mode, 'cors');
    assert.equal(init.redirect, 'error');
    assert.equal(init.referrerPolicy, 'no-referrer');
    return reply();
  });
  const reason = (type: string) => (e: unknown) => e instanceof ReadingImageError && e.reason === type;
  assert(canReadPage(card));
  assert(!canReadPage({ ...card, url: 'https://127.0.0.1/' }));
  await assert.rejects(get('https://example.org/other.webp'), reason('unavailable'));
  await assert.rejects(get(preview, { ...access, web: false }), reason('unavailable'));
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal((await get()).type, 'image/webp');
  reply = () => new Response('denied', { status: 403 });
  await assert.rejects(get(), reason('unavailable'));
  reply = () => new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } });
  await assert.rejects(get(), reason('format'));
  reply = () =>
    new Response(new Uint8Array(4 * 1024 * 1024 + 1), { headers: { 'content-type': 'image/jpeg' } });
  await assert.rejects(get(), reason('size'));
  controller.abort();
  await assert.rejects(get(), reason('unavailable'));
  assert.equal(fetch.mock.callCount(), 4);
});
