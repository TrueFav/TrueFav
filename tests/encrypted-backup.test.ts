import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import assert from 'node:assert/strict';
import test from 'node:test';
import { restoreBackup, verifyBackup } from '../src/lib/backup';
import {
  decryptBackup,
  encryptBackup,
  isEncryptedBackup,
  writeEncryptedBackup,
} from '../src/lib/encrypted-backup';
import { profileSalt, deriveProfileKey } from '../src/lib/profile-crypto';
import {
  listPosts,
  readArticleBodies,
  saveBookmark,
  saveNote,
  setMeta,
  updateTags,
  getSettings,
} from '../src/lib/repository';
import { unpack } from '../src/lib/article-search';
import { importPins, listCardPins, listTagPins } from '../src/lib/pins';
import { attached, red } from './image-fixture';

const password = '雨上がりの桜並木を歩こう🌸';

async function fresh() {
  assert.equal(indexedDB, memory);
  await new Promise<void>((resolve, reject) => {
    const req = memory.deleteDatabase('truefav');
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

test('暗号化バックアップで全カード、内部リンク、タグ、本文、画像を復元し、再取込で複製しない', async (t) => {
  await fresh();
  t.after(fresh);
  const destination = await saveNote({ title: '歩くコース', memo: '川沿いで昼食' });
  const start = await saveNote({ title: '旅程', memo: '参照 [[歩くコース]]\n- [ ] 地図' });
  assert.equal(start.noteLinks?.[0].id, destination.id);
  const articles = new Map<string, string>();
  for (let n = 0; n < 125; n++) {
    const article = { text: '試験用の記事本文 ' + n + '。'.repeat(1000), truncated: false };
    const card = await saveBookmark(
      {
        title: '散歩道 ' + n,
        url: 'https://walk.example/' + n,
        text: '案内 ' + n,
        memo: 'メモ ' + n,
        ...(!n ? { attachments: attached() } : {}),
      },
      'capture',
      article,
    );
    articles.set(card.id, article.text);
  }
  await updateTags([...articles.keys(), start.id], ['旅', '検査']);
  await importPins([start.id, destination.id], ['旅', 'カードがないタグ']);
  const snapshot = async () => (await listPosts()).sort((a, b) => a.id.localeCompare(b.id));
  const expected = await snapshot();
  await setMeta('settings', { confirmBeforeSave: false });
  const parts: Blob[] = [];
  await writeEncryptedBackup(password, async (chunk) => {
    parts.push(chunk);
  });
  await fresh();
  const settings = await getSettings();
  const clear = await decryptBackup(new Blob(parts), password);
  assert.deepEqual(await restoreBackup(clear), {
    imported: 127,
    restored: 125,
    skipped: 0,
    shortcuts: { cards: 2, pinned: 2, searches: 0 },
  });
  assert.deepEqual(await listCardPins(), [start.id, destination.id]);
  assert.deepEqual(await listTagPins(), ['旅', 'カードがないタグ']);
  assert.deepEqual(await snapshot(), expected);
  assert.deepEqual(await getSettings(), settings);
  const bodies = await readArticleBodies([...articles.keys()]);
  for (const [i, text] of [...articles.values()].entries()) assert.equal(await unpack(bodies[i]!), text);
  assert.equal((await restoreBackup(clear))?.imported, 0);
  assert.deepEqual(await snapshot(), expected);
});

test('暗号化バックアップは別端末で記事本文と添付画像を復元し、接続情報を取り込まない', async (t) => {
  await fresh();
  t.after(fresh);
  const note = '読書室の開館時間を確認する';
  const article = { text: '架空の記事本文と検索用の見出し', truncated: false };
  const source = {
    url: 'https://private.example/reading',
    title: '架空の読書室',
    memo: note,
    text: '摘要',
    attachments: attached(),
  };
  const saved = await saveBookmark(source, 'capture', article);
  await setMeta('truefav:sync-credentials', { token: 'not-for-backups' });
  const receipts: string[] = [];
  const parts: Blob[] = [];
  const stats = await writeEncryptedBackup(
    password,
    async (part) => {
      parts.push(part);
    },
    undefined,
    undefined,
    {
      record(id) {
        receipts.push(id);
      },
    },
  );
  assert.deepEqual(stats, { count: 1, articles: 1 });
  assert.deepEqual(receipts, [saved.id]);
  const file = new Blob(parts);
  assert.ok(await isEncryptedBackup(file));
  const raw = await file.text();
  for (const word of [
    password,
    note,
    source.title,
    source.url,
    article.text,
    red,
    saved.id,
    'not-for-backups',
  ])
    assert.ok(!raw.includes(word));
  await fresh();
  await assert.rejects(decryptBackup(file, '誤ったパスワード'));
  const restored = await decryptBackup(file, password);
  assert.ok(!(await isEncryptedBackup(restored)));
  assert.ok(!(await restored.text()).includes('not-for-backups'));
  const again = await encryptBackup(restored, password);
  assert.notEqual(raw.split('\n')[0], (await again.text()).split('\n')[0]);
  assert.equal((await verifyBackup(restored)).count, 1);
  assert.equal(await restoreBackup(restored, () => false), undefined);
  assert.deepEqual(await listPosts(), []);
  assert.deepEqual(await restoreBackup(restored), { imported: 1, restored: 1, skipped: 0 });
  assert.deepEqual(await listPosts(), [saved]);
  assert.equal(await unpack((await readArticleBodies([saved.id]))[0]!), article.text);
  assert.equal((await restoreBackup(restored))?.skipped, 1);
});

test('短いパスワードでは暗号化ファイルを作らず、書き込み失敗を成功扱いしない', async () => {
  await assert.rejects(
    writeEncryptedBackup('短すぎる', async () => assert.fail('書き込み前に止める')),
    /Invalid encrypted backup/,
  );
  let writes = 0;
  await assert.rejects(
    writeEncryptedBackup(password, async () => {
      if (++writes === 2) throw new DOMException('Full', 'QuotaExceededError');
    }),
    { name: 'QuotaExceededError' },
  );
  assert.equal(writes, 2);
});

test('再利用した自動保存用の鍵でも世代と順番を区別し、末尾が欠けたら全体を拒否する', async () => {
  const id = crypto.randomUUID(),
    salt = profileSalt();
  const key = await deriveProfileKey(id, password, salt);
  const opts = { id, salt, key };
  // UTF-8の多バイト文字が区切りをまたぐ場合も加工しない。
  const input = new Blob(['a'.repeat(512 * 1024 - 1), '🪷喫茶\n', 'b'.repeat(1024)]);
  const first = await encryptBackup(input, opts);
  assert.equal(await (await decryptBackup(first, opts)).text(), await input.text());
  assert.equal(await (await decryptBackup(first, password)).text(), await input.text());
  await assert.rejects(decryptBackup(first, { ...opts, id: 'other' }));
  const second = await encryptBackup(new Blob(['別の世代']), opts);
  const [header, one, two, last] = (await first.text()).trimEnd().split('\n');
  const [another, old] = (await second.text()).split('\n');
  assert.notEqual(header, another);
  for (const rows of [
    [header, one, two],
    [header, two, one, last],
    [header, one, one, last],
    [header, old, two, last],
    [another, one, two, last],
    [header, one, two, last, last],
    ['未知の形式'],
    ['x'.repeat(1025)],
  ]) {
    await assert.rejects(decryptBackup(new Blob([rows.join('\n'), '\n']), opts));
  }
  // 正しく復号できても形式が不正なら取り込みの確認に進まない。
  await assert.rejects(restoreBackup(await decryptBackup(second, opts), () => assert.fail('形式が不正')));
});
