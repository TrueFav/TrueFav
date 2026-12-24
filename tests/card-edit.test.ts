import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { request } from '../src/lib/indexed-db';
import { importReceipt } from '../src/lib/mobile-inbox';
import {
  listLibraryRecords,
  listPending,
  listRecords,
  loadAttachments,
  readArticleForSync,
  saveBookmark,
  saveNote,
  updateCardDetails,
} from '../src/lib/repository';
import { attached, blue, red } from './image-fixture';

const url = 'https://example.org/article';
const clear = async () => {
  assert.equal(indexedDB, memory);
  await request(memory.deleteDatabase('truefav'));
};

describe('保存済みカードの編集', () => {
  beforeEach(clear);
  after(clear);

  test('改題・タグ・本文・添付の変更を同じ版に保存し、保存済み記事は残す', async () => {
    const original = await saveBookmark(
      { url, title: '元の題', text: '説明', memo: '前', attachments: attached() },
      'new',
      { text: '保存済みの記事本文', truncated: false },
    );
    const article = await readArticleForSync(original.id);
    assert(article);
    const [row] = await listLibraryRecords();
    assert.equal(row.attachments, undefined);
    await updateCardDetails(row, { title: ' 新しい題 ', tags: ['旅行'], memo: '後' });
    const [changed] = await listRecords();
    assert.equal(changed.kind, 'bookmark');
    assert.deepEqual(changed, {
      ...original,
      title: '新しい題',
      tags: ['旅行'],
      memo: '後',
      updatedAt: changed.updatedAt,
    });
    assert(changed.updatedAt > original.updatedAt);
    await assert.rejects(updateCardDetails(row, { title: '古い版', attachments: { images: [] } }));
    await assert.rejects(
      updateCardDetails(changed, { title: '失敗', attachments: { images: [{ data: 'bad' }] } }),
    );
    assert.deepEqual(await listPending(), [changed]);
    await updateCardDetails(changed, { title: '表紙変更', attachments: { ...attached(), cover: 0 } });
    const [newer] = await listLibraryRecords();
    assert.deepEqual(await loadAttachments(newer), { ...attached(), cover: 0 });
    await updateCardDetails(newer, { title: '', attachments: { images: [] } });
    const [last] = await listRecords();
    assert(last.kind === 'bookmark');
    assert.equal(last.title, 'example.org');
    assert.equal(last.attachments, undefined);
    assert.deepEqual(await readArticleForSync(original.id), article);
    assert.deepEqual(await listPending(), [last]);
  });

  test('手入力の投稿者・概要とURLを分離して保存し、自動の共有受信や古い版から上書きしない', async () => {
    const receipt = {
      receiptId: crypto.randomUUID(),
      receivedAt: new Date().toISOString(),
      text: url,
      title: '資料',
    };
    const source = { authorOverride: '編集者', text: '参考 https://example.net/page' };
    assert.equal((await importReceipt(receipt, { source })).status, 'added');
    const [original] = await listRecords();
    assert.equal(original.url, url);
    assert.equal(original.authorOverride, source.authorOverride);
    assert.equal(original.text, source.text);
    assert.equal((await importReceipt(receipt, { source })).status, 'duplicate');
    assert.equal(
      (await importReceipt(receipt, { source: { ...source, authorOverride: '同名の別人' } })).status,
      'conflict',
    );
    await updateCardDetails(original, { authorOverride: '書き手', text: '別の説明', memo: '要約' });
    await assert.rejects(updateCardDetails(original, { authorOverride: '古い編集', text: '古い本文' }));
    const [saved] = await listRecords();
    assert.equal(saved.authorOverride, '書き手');
    assert.equal(saved.text, '別の説明');
    assert.equal(saved.memo, '要約');
    assert.deepEqual(await listPending(), [saved]);
    await importReceipt({ ...receipt, text: url + '/shared', source });
    const other = (await listRecords()).find((row) => row.url !== url)!;
    assert.equal(other.authorOverride, undefined);
    assert.equal(other.text, '');
  });

  test('メモの添付だけを変更でき、画像指定のない更新は既存画像を保持する', async () => {
    const note = await saveNote({ memo: '予定', attachments: attached() });
    const renamed = await saveNote({ title: '旅程', memo: '予定' }, note);
    assert.deepEqual(renamed.attachments, attached());
    const latest = await saveNote({ memo: '予定', attachments: { images: [] } }, renamed);
    assert(latest.updatedAt > renamed.updatedAt);
    assert.equal(latest.attachments, undefined);
    await assert.rejects(saveNote({ memo: '競合', attachments: attached() }, renamed));
    assert.deepEqual(await listPending(), [latest]);
  });

  test('新規リンクの表紙指定は編集画面だけが行い、受信データに混じった指定は無視する', async () => {
    const receipt = {
      receiptId: crypto.randomUUID(),
      receivedAt: new Date().toISOString(),
      text: url,
      images: [red, blue],
      cover: 1,
    };
    await importReceipt(receipt);
    assert.equal((await importReceipt(receipt, { cover: 1 })).status, 'conflict');
    assert.equal((await importReceipt(receipt, { cover: undefined })).status, 'conflict');
    assert.equal((await importReceipt(receipt, { cover: 0 })).status, 'duplicate');
    await importReceipt({ ...receipt, text: url + '/chosen' }, { cover: 1 });
    await importReceipt({ ...receipt, text: url + '/none' }, { cover: undefined });
    const posts = await listRecords();
    const cover = (suffix: string) => posts.find((p) => p.url === url + suffix)!.attachments!.cover;
    assert.equal(cover(''), 0);
    assert.equal(cover('/chosen'), 1);
    assert.equal(cover('/none'), undefined);
  });
});
