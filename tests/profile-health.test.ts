import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { indexedDB as memory } from 'fake-indexeddb';
import { profileArticles } from '../src/lib/profile-articles';
import { backupSummary, rememberProfileBackup, savedProfileBackup } from '../src/lib/profile-backup';
import { measureProfileSync } from '../src/lib/profile-measure';
import { createProfile, unlockProfile } from '../src/lib/profiles';
import { encodeProfileData } from '../src/lib/profile-sync';
import { profileSyncLimit, profileUsageLevel } from '../src/lib/profile-usage';
import { request } from '../src/lib/indexed-db';
import { listRecords, saveBookmark, saveNote } from '../src/lib/repository';
import { attached } from './image-fixture';
import { importPins, readPinState } from '../src/lib/pins';

test('ファイル実績とダウンロード開始を区別し、旧版フォルダーの暗号化は推測しない', async () => {
  const id = crypto.randomUUID();
  const record = { at: 101, versions: [], source: 'folder' as const };
  assert.equal(backupSummary(record).file?.encrypted, undefined);
  assert.equal(backupSummary({ ...record, encrypted: true }).file?.encrypted, true);
  assert.equal(backupSummary({ ...record, source: 'html' }).file?.encrypted, false);
  assert.equal(backupSummary({ ...record, source: 'jsonl' }).file?.encrypted, false);
  assert.equal(backupSummary(undefined, 102).file, undefined);
  await rememberProfileBackup(id, backupSummary(undefined, 102));
  await rememberProfileBackup(id, backupSummary({ ...record, source: 'tfbackup' }, 99));
  assert.deepEqual(await savedProfileBackup(id), {
    file: { at: 101, encrypted: true },
    download: 102,
  });
  await rememberProfileBackup(id, { file: { at: 103, encrypted: false } });
  assert.deepEqual(await savedProfileBackup(id), {
    file: { at: 103, encrypted: false },
  });
  assert.deepEqual(await savedProfileBackup(crypto.randomUUID()), {});
});

test('同期ファイルは80%で注意、64 MiBまでは送信可能', () => {
  const first = Math.ceil(profileSyncLimit * 0.8);
  assert.equal(profileUsageLevel(first - 1), 'normal');
  assert.equal(profileUsageLevel(first), 'near');
  assert.equal(profileUsageLevel(64 * 1024 ** 2), 'near');
  assert.equal(profileUsageLevel(64 * 1024 ** 2 + 1), 'over');
});

test('記事・削除履歴・画像を含む計測値を保護あり・なしの実際の同期形式と照合', async (t) => {
  // このテストではテスト用の保存領域だけを使い、タブのプロファイルを固定しない。
  const reset = async () => {
    assert.equal(indexedDB, memory);
    await request(memory.deleteDatabase('truefav'));
  };
  await reset();
  t.after(reset);
  const password = 'ロックしたプロファイル専用の架空パスワード';
  const profile = await createProfile('架空のプロファイル', password);
  const key = await unlockProfile(profile.descriptor, password);
  const local = await createProfile('ローカル');

  async function check() {
    const posts = await listRecords();
    const articles = await profileArticles(posts);
    for (const p of [local, profile]) {
      const data = await encodeProfileData(
        p,
        p === profile ? key : undefined,
        posts,
        articles,
        await readPinState(),
      );
      assert.equal(await measureProfileSync(p, () => true), Buffer.byteLength(data));
    }
  }
  await check();
  const note = await saveNote({ memo: '😀\n引用 " と多言語 📝' });
  await importPins([note.id], ['架空のタグ']);
  await check();
  const article = {
    url: 'https://example.invalid/text',
    title: '圧縮済み',
    text: '',
    attachments: attached(),
  };
  await saveBookmark(article, 'capture', {
    text: '本文'.repeat(8000),
    truncated: true,
  });
  await saveBookmark({ ...article, url: 'https://example.invalid/2' }, 'capture', {
    text: '短い文',
    truncated: false,
  });
  await check();
  await saveBookmark(article, 'capture', null);
  await check();
  await assert.rejects(measureProfileSync(profile, () => false));
});
