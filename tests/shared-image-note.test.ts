import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { red, blue, alpha } from './image-fixture';
import { prepareSharedImageNote, type ImageReceipt } from '../src/lib/shared-image-note';
import {
  handoffSummary,
  importPost,
  listRecords,
  listPending,
  removePosts,
  saveNote,
  updateTrash,
} from '../src/lib/repository';
import { request } from '../src/lib/indexed-db';
import { libraryDatabase } from '../src/lib/profile-context';
import { noteKey } from '../src/lib/note-url';
import { markdownReferences } from '../src/lib/markdown';
import { normalizePost } from '../src/lib/validation';
import { backupBlob, restoreBackup, verifyBackup } from '../src/lib/backup';
import { encryptBackup, decryptBackup } from '../src/lib/encrypted-backup';
import { writeOfflineHtml } from '../src/lib/offline-viewer';
import { extractOfflineBackup } from '../src/lib/offline-import';
import { exportJSON, exportCSV, parseImport } from '../src/lib/transfer';
import { sharedCard } from '../src/lib/mcp-scope';
import { groupOf, encodePack, decodePack } from '../src/lib/packed-format';

const receipt: ImageReceipt = {
  receiptId: '5202a91b-6bbe-47e1-b287-49e01f393e37',
  receivedAt: '2026-01-02T03:04:05.000Z',
  images: [red, blue, alpha, red],
  title: '見返したい画像',
  tags: ['休日'],
};
const privateText = 'OCRのみの架空文字列';
const input = { ...receipt, ocr: privateText, source: 'private-file.png', share: true };

test('共有画像は通常の単独メモと添付に限定。元のパス、認識結果、共有許可を取り込まない', async () => {
  const note = await prepareSharedImageNote(input);
  assert.equal(noteKey(note.url), receipt.receiptId);
  assert.equal(note.text, '');
  assert.equal(note.updatedAt, receipt.receivedAt);
  assert.deepEqual(note, normalizePost(note));
  assert.deepEqual(note.attachments, {
    cover: 0,
    images: receipt.images.map((data, i) => ({ data, source: 'image-' + (i + 1) + '.webp' })),
  });
  assert.deepEqual(
    markdownReferences(note.memo!)
      .filter((r) => r.image)
      .map((r) => r.target),
    note.attachments!.images.map((i) => i.source),
  );
  const allowed = sharedCard(note, { memos: true, images: true, files: true });
  assert.equal(allowed?.attachments, undefined);
  assert.equal(sharedCard(note, { memos: false, images: true, files: true }), undefined);
  for (const text of [JSON.stringify(note), JSON.stringify(allowed), exportJSON([note]), exportCSV([note])]) {
    assert(!text.includes(privateText));
    assert(!text.includes(input.source));
  }
  for (const [text, format] of [
    [exportJSON([note]), 'json'],
    [exportCSV([note]), 'csv'],
  ]) {
    const { posts, skipped } = parseImport(text, format);
    assert.equal(skipped, 0);
    assert.deepEqual(posts[0].attachments, note.attachments);
  }
});

test('既存の同期形式で画像1枚と文中の参照、追記の改行を維持する', async () => {
  const memo = '  改行を維持する  \n\n次の行\n';
  const note = await prepareSharedImageNote({ ...input, images: [red], memo });
  assert.equal(note.memo, '![](image-1.webp)\n\n' + memo);
  const name = groupOf(note.id);
  const { text } = await encodePack(name, [note]);
  assert(!text.includes(privateText));
  assert.deepEqual((await decodePack(name, text)).records.get(note.id), note);
});

test('未対応の画像、枚数、長さ、受信IDは一部だけ保存せず、変換時に止める', async () => {
  for (const bad of [
    { images: [] },
    { images: [...receipt.images, blue] },
    { images: [red, 'invalid'] },
    { images: ['data:image/webp;base64,' + red] },
    { images: [{ data: red, share: true }] },
    { receiptId: '' },
    { receiptId: 'https://example.com/' },
    { receivedAt: 'invalid' },
    { memo: 'あ'.repeat(100000) },
  ])
    await assert.rejects(prepareSharedImageNote({ ...input, ...bad } as ImageReceipt));
});

async function fresh() {
  assert.equal(indexedDB, memory);
  await request(memory.deleteDatabase('truefav'));
}
describe('共有画像を既存の保存経路で往復', () => {
  beforeEach(fresh);
  after(fresh);
  test('0.20.6の画像付きメモを復元でき、同じ内容を受け取ると当時のカード形式になる', async () => {
    // 0.20.6のbackupBlobで書き出した架空データ。現在のコードで作り直さない。
    const original = `{"app":"TrueFav","format":"library","version":1,"exportedAt":"2026-12-23T06:12:40.652Z"}
{"post":{"kind":"bookmark","id":"web-71af6ee3f62b996152e738ec40e0c1facd91c2c5469dc42c065a427ff7bd81c1","url":"https://notes.truefav.invalid/5202a91b-6bbe-47e1-b287-49e01f393e37","title":"見返したい画像","text":"","memo":"![](image-1.webp)","attachments":{"images":[{"data":"UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoIAAgAAgA0JaACdLoB+AADsAD+8MQL/yC5YXXI1/8gP+QH/ID/+PIAAAA=","source":"image-1.webp"}],"cover":0},"tags":["休日"],"savedAt":"2026-01-02T03:04:05.000Z","updatedAt":"2026-01-02T03:04:05.000Z"}}
{"end":true,"count":1,"articles":0,"hash":"e5e6aa8a311670d04f728c50ccd8ed4b85bea1d7fa217d2cbd4a4ab4ca0a2030"}
`;
    const file = new Blob([original]);
    assert.equal((await restoreBackup(file))?.imported, 1);
    const expected = JSON.parse(original.split('\n')[1]).post;
    assert.deepEqual(await listRecords(), [expected]);
    assert.deepEqual(await prepareSharedImageNote({ ...receipt, images: [red] }), expected);
  });
  test('重複した受け付けは同時でも1件。編集、ゴミ箱、完全削除後も再受信で上書きしない', async () => {
    const note = await prepareSharedImageNote(input);
    const again = await prepareSharedImageNote({ ...input, images: [blue] });
    const added = await Promise.all([importPost(note), importPost(note)]);
    assert.equal(added.filter(Boolean).length, 1);
    assert.deepEqual(await handoffSummary(), { count: 1, hasImageNotes: true });
    assert.equal((await listPending()).length, 1);
    const edit = await saveNote({ memo: note.memo + '\n\n追記' }, note);
    assert.equal(await importPost(again), false);
    assert.deepEqual((await listRecords())[0], edit);
    assert.deepEqual(edit.attachments, note.attachments);
    await updateTrash([edit], 'move');
    assert.deepEqual(await handoffSummary(), { count: 0, hasImageNotes: false });
    assert.equal(await importPost(note), false);
    await removePosts([edit.id]);
    assert.deepEqual(await handoffSummary(), { count: 0, hasImageNotes: false });
    assert.equal(await importPost(note), false);
    assert((await listRecords())[0].deletedAt);
    const another = await prepareSharedImageNote({ ...input, receiptId: crypto.randomUUID() });
    assert(await importPost(another));
  });
  test('データベースの版を変えず、通常・暗号化・閲覧用HTMLの各バックアップから復元できる', async () => {
    const note = await prepareSharedImageNote(input);
    assert(await importPost(note));
    assert.equal((await libraryDatabase()).version, 1);
    const { file } = await backupBlob();
    const html: Blob[] = [];
    await writeOfflineHtml(async (part) => {
      html.push(part);
    });
    const password = '試験用の画像だけを復元する';
    const encrypted = await encryptBackup(file, password);
    const copies = [
      file,
      await decryptBackup(encrypted, password),
      await extractOfflineBackup(new Blob(html)),
    ];
    for (const copy of copies) {
      await fresh();
      assert(!(await copy.text()).includes(privateText));
      assert.equal((await verifyBackup(copy)).count, 1);
      assert.equal((await restoreBackup(copy))?.imported, 1);
      assert.deepEqual(await listRecords(), [note]);
    }
  });
});
