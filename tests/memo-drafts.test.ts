import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';
import { indexedDB as memory } from 'fake-indexeddb';
import { request } from '../src/lib/indexed-db';
import { backupBlob } from '../src/lib/backup';
import {
  changeMemoDraft,
  draftChanged,
  draftKey,
  DraftFullError,
  draftLimit,
  draftWriter,
  openEditorDraft,
  readMemoDraft,
} from '../src/lib/memo-drafts';
import { saveMemoEdit } from '../src/lib/memo-edit';
import { getMeta, listRecords, saveBookmark, saveNote, setMeta, updateTrash } from '../src/lib/repository';
import { UserError } from '../src/lib/user-error';

const data = 'UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoIAAgAAgA0JaACdLoB+AADsAD+8MQL/yC5YXXI1/8gP+QH/ID/+PIAAAA=';
const attachments = { images: [{ data }], cover: 0 };
const clear = () => request(memory.deleteDatabase('truefav'));
describe('下書きと編集中の添付画像', () => {
  beforeEach(clear);
  after(clear);
  test('入力前と同じかを、改行・添付の解除・履歴のリンク・確定前のタグも含めて判定する', () => {
    const initial = { title: '題', memo: '一\r\n二', selectedTags: ['旅'] };
    assert.equal(draftChanged(initial, { memo: '一\n二' }, false), false);
    assert.equal(draftChanged({ memo: '' }, { memo: '  ', title: ' ' }, true), false);
    for (const edit of [
      { title: '' },
      { attachments: { images: [] } },
      { noteLinks: [{ kind: 'wiki' as const, id: 'note', target: 'リンク' }] },
      { tags: '未確定' },
      { selectedTags: [] },
      { source: { text: '' } },
    ])
      assert.equal(draftChanged(initial, { ...initial, ...edit }, false), true);
    assert.equal(draftChanged({ memo: '' }, { memo: '', url: 'https://sample.example/' }, true), true);
  });
  test('書き込み開始時の版を保ち、再登録したカードには別世代の下書きを開かず、消さない', async () => {
    const note = await saveNote({ memo: '編集前' });
    const editor = await openEditorDraft('note', note);
    await editor.write({ memo: '編集中', attachments });
    const newer = await saveNote({ memo: '別の端末' }, note);
    const session = await openEditorDraft('note', newer);
    assert.equal(session.changed, true);
    assert.equal(session.draft?.version, note.updatedAt);
    assert.equal(session.draft?.savedAt, note.savedAt);
    await assert.rejects(openEditorDraft('note', { ...newer, savedAt: '別世代' }), UserError);
    assert.deepEqual((await openEditorDraft('note', newer)).draft, session.draft);
    await session.write({ memo: '別のメモに退避' }, session.draft?.version);
    assert.equal((await openEditorDraft('note', newer)).changed, true);
    await session.write({ memo: '最新の版と照合済み' });
    assert.equal((await openEditorDraft('note', newer)).changed, false);
    await session.finish();
    assert.equal((await openEditorDraft('note', newer)).draft, undefined);
  });
  test('カード詳細とモバイルの保存は本文の必須条件、無題、添付、改行、競合を同じように扱う', async () => {
    await assert.rejects(saveMemoEdit(undefined, { memo: ' ', tags: [] }), UserError);
    const { created } = await saveMemoEdit(undefined, { memo: '一\r\n二', tags: [], attachments });
    assert.ok(created);
    assert.equal(created.title, '');
    assert.deepEqual(await saveMemoEdit(created, { title: '題', memo: '一\n二', tags: ['旅'] }), {
      id: created.id,
    });
    const [latest] = await listRecords();
    assert.equal(latest.memo, '一\r\n二');
    assert.deepEqual(latest.attachments, attachments);
    await assert.rejects(saveMemoEdit(created, { memo: '古い画面から', tags: [] }), UserError);
    const link = await saveBookmark({ url: 'https://sample.example/', title: '例', text: '', memo: '前' });
    assert.deepEqual(await saveMemoEdit(link, { memo: '', tags: ['旅'] }), { id: link.id });
    const updated = (await listRecords()).find((row) => row.id === link.id);
    assert.equal(updated?.memo, undefined);
    assert.deepEqual(updated?.tags, ['旅']);
  });
  test('旧版を読み、本文更新中に画像が消えず、別の編集画面からは削除や上書きができない', async () => {
    const old = { revision: 'old', memo: '旧版の本文' };
    await setMeta(draftKey('new-note'), old);
    const draft = await readMemoDraft('new-note');
    assert.deepEqual(draft, old);
    const first = draftWriter('new-note', draft);
    const other = draftWriter('new-note', draft);
    await first.write({ memo: '添付を追加', attachments });
    await Promise.all(['追記', '書きかけ'].map((memo) => first.write({ memo, attachments })));
    await assert.rejects(other.write({ memo: '競合' }));
    await assert.rejects(other.finish());
    const current = await readMemoDraft('new-note');
    assert.equal(current?.memo, '書きかけ');
    assert.deepEqual(current?.attachments, attachments);
    assert.doesNotMatch(await (await backupBlob()).file.text(), /書きかけ|UklGRjw/);
    await first.write({ memo: '画像のみ削除', attachments: { images: [] } });
    assert.deepEqual((await readMemoDraft('new-note'))?.attachments, { images: [] });
    await first.finish();
    await first.write({ memo: '遅れた入力' });
    assert.equal(await readMemoDraft('new-note'), undefined);
    assert.equal(await getMeta('memo-draft-images:new-note'), undefined);
  });
  test('有効期限・件数・本文と画像の上限を守り、保存失敗で以前の内容を消さない', async () => {
    const draft = { memo: '未確定', revision: 'v1', attachments };
    await changeMemoDraft('new-note', undefined, draft);
    await assert.rejects(changeMemoDraft('new-note', 'v1', { ...draft, memo: 'a'.repeat(1024 * 1024) }));
    await assert.rejects(
      changeMemoDraft('new-note', 'v1', { ...draft, attachments: { images: [{ data: 'bad' }] } }),
    );
    assert.deepEqual(await readMemoDraft('new-note'), draft);
    for (let i = 1; i < draftLimit; i++) {
      const card = await saveNote({ memo: '保存済み' });
      await changeMemoDraft(`card:${card.id}`, undefined, { memo: '編集', revision: 'v' });
    }
    await assert.rejects(changeMemoDraft('new-link', undefined, draft), DraftFullError);
    assert.deepEqual(await readMemoDraft('new-note'), draft);
    const key = draftKey('new-note');
    await setMeta(key, { ...(await getMeta<object>(key)), expires: Date.now() - 1 });
    await changeMemoDraft('new-link', undefined, draft);
    assert.equal(await readMemoDraft('new-note'), undefined);
    assert.equal(await getMeta('memo-draft-images:new-note'), undefined);
  });
  test('別世代への書き込みを防ぎ、ゴミ箱から復元できる間は保持し、完全削除で画像も消す', async () => {
    const note = await saveNote({ memo: '保存した本文' });
    const target = `card:${note.id}` as const;
    const draft = { memo: '編集', revision: 'v', savedAt: note.savedAt, attachments };
    await assert.rejects(changeMemoDraft(target, undefined, { ...draft, savedAt: '2000-01-01T00:00:00Z' }));
    await changeMemoDraft(target, undefined, draft);
    await updateTrash([note], 'move');
    assert.deepEqual(await readMemoDraft(target), draft);
    await assert.rejects(changeMemoDraft(target, 'v', draft));
    await updateTrash(await listRecords(), 'purge');
    assert.equal(await readMemoDraft(target), undefined);
    assert.equal(await getMeta('memo-draft-images:' + target), undefined);
  });
});
