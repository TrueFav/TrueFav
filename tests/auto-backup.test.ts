import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {
  backupState,
  clearRecoveryHistory,
  enableBackups,
  mirrorBackup,
  recoveryFile,
  runAutoBackup,
  setBackupFolder,
  setBackupShortcuts,
  type BackupFolder,
} from '../src/lib/auto-backup';
import { listPosts, saveBookmark, setMeta, updateMemo, updateTrash } from '../src/lib/repository';
import { readBackupSnapshot, restoreBackup } from '../src/lib/backup';
import { attached } from './image-fixture';
import { createShortcutStore, libraryShortcutsKey } from '../src/lib/library-shortcuts';

const day = 86_400_000;
const now = Date.UTC(2026, 11, 15);
test('検索条件の自動バックアップは初期オフで、ピンだけの変更も新しい世代になる', async () => {
  await clearRecoveryHistory();
  await saveBookmark({ url: 'https://auto.example/pins', title: 'pins', text: '' });
  const store = createShortcutStore(false);
  await store.change({ type: 'pin', tag: '読書', pinned: true });
  await enableBackups(true);
  const latest = async () => {
    const state = await runAutoBackup(true, now);
    const file = await recoveryFile(state.history[0]);
    return JSON.parse((await file.text()).split('\n')[0]).shortcuts;
  };
  assert.equal(await latest(), undefined);
  await setBackupShortcuts(true);
  assert.deepEqual((await latest()).pinned, ['読書']);
  await store.change({ type: 'pin', tag: '散歩', pinned: true });
  assert.deepEqual((await latest()).pinned, ['散歩', '読書']);
  await setBackupShortcuts(false);
  assert.equal(await latest(), undefined);
  await clearRecoveryHistory();
  await setMeta(libraryShortcutsKey, { pinned: [], searches: [] });
});
test('automatic recovery is opt in, daily, deduplicated, bounded and recoverable with the main DB unavailable', async () => {
  await clearRecoveryHistory();
  const saved = await saveBookmark(
    { url: 'https://auto.example/a', title: '資料', text: '概要', attachments: attached() },
    'capture',
    { text: '検索本文', truncated: false },
  );
  assert.equal((await backupState()).enabled, false);
  assert.equal((await runAutoBackup(true, now)).history.length, 0);
  await enableBackups(true);
  const first = (await runAutoBackup(false, now)).history[0];
  assert.ok(first);
  assert.equal((await runAutoBackup(false, now + day)).history.length, 1);
  const rows = await readBackupSnapshot(await recoveryFile(first), (p) => p.id === saved.id, true);
  assert.deepEqual(rows[0].post.attachments, attached());
  assert.ok(rows[0].article?.item);
  await updateMemo(saved.id, '新しいメモ');
  assert.equal((await runAutoBackup(false, now + day + 1)).history.length, 1);
  await Promise.all([runAutoBackup(false, now + 2 * day), runAutoBackup(false, now + 2 * day)]);
  assert.equal((await backupState()).history.length, 2);
  for (const n of [3, 4]) {
    await updateMemo(saved.id, 'メモ' + n);
    await runAutoBackup(false, now + n * day);
  }
  const points = (await backupState()).history;
  assert.deepEqual(
    points.map((p) => p.at),
    [4, 3, 2].map((n) => now + n * day),
  );
  await assert.rejects(recoveryFile(first));
  await setMeta('article-body:' + saved.id, undefined);
  const broken = await runAutoBackup(true, now + 5 * day);
  assert.equal(broken.problem, 'archive');
  assert.deepEqual(broken.history, points);
  await updateTrash(await listPosts(), 'move');
  assert.deepEqual((await runAutoBackup(true, now + 6 * day)).history, points);
  await enableBackups(false);
  await new Promise<void>((resolve, reject) => {
    const r = indexedDB.deleteDatabase('truefav');
    r.onsuccess = () => resolve();
    r.onerror = () => reject(r.error);
  });
  assert.equal((await listPosts()).length, 0);
  const copy = await recoveryFile(points[0]);
  assert.match(await copy.text(), /メモ4/);
  const result = await restoreBackup(copy);
  assert.equal(result?.imported, points[0].count);
  assert.ok(result?.restored);
  assert.equal((await listPosts()).find((row) => row.id === saved.id)?.memo, 'メモ4');
  assert.equal((await clearRecoveryHistory()).history.length, 0);
  await assert.rejects(recoveryFile(points[0]));
});

test('a failed rotation leaves all three recovery files readable until retry', async (t) => {
  await clearRecoveryHistory();
  const card = await saveBookmark({ url: 'https://auto.example/rotation', title: '世代交代', text: '概要' });
  await enableBackups(true);
  for (const n of [1, 2, 3]) {
    await updateMemo(card.id, '世代' + n);
    await runAutoBackup(true, now + n * day);
  }
  const previous = (await backupState()).history;
  assert.equal(previous.length, 3);
  await updateMemo(card.id, '世代4');

  // 新しいファイルの追加と最古の削除を予約した後、履歴の更新だけを一度失敗させる。
  const put = IDBObjectStore.prototype.put;
  let failed = false;
  t.mock.method(
    IDBObjectStore.prototype,
    'put',
    function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
      if (!failed && this.name === 'backups' && args[1] === 'state') {
        failed = true;
        throw new DOMException('空き容量がありません。', 'QuotaExceededError');
      }
      return put.apply(this, args);
    },
  );
  const interrupted = await runAutoBackup(true, now + 4 * day);
  assert.equal(interrupted.problem, 'archive');
  assert.deepEqual((await backupState()).history, previous);
  for (const point of previous) await recoveryFile(point);

  const retry = await runAutoBackup(true, now + 4 * day);
  assert.equal(retry.problem, undefined);
  assert.deepEqual(retry.history.slice(1), previous.slice(0, 2));
  assert.match(await (await recoveryFile(retry.history[0])).text(), /世代4/);
  await assert.rejects(recoveryFile(previous[2]));
  await clearRecoveryHistory();
});

test('a damaged latest copy is replaced without rotating two older working copies', async () => {
  await clearRecoveryHistory();
  const card = await saveBookmark({
    url: 'https://auto.example/corruption',
    title: '復元テスト',
    text: '概要',
  });
  await enableBackups(true);
  for (const n of [1, 2, 3]) {
    await updateMemo(card.id, '変更' + n);
    await runAutoBackup(true, now + n * day);
  }
  const [latest, ...older] = (await backupState()).history;
  const bytes = new Uint8Array(await (await recoveryFile(latest)).arrayBuffer());
  bytes[0] ^= 1;
  await new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('truefav-recovery');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('backups', 'readwrite');
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
      tx.objectStore('backups').put(new Blob([bytes]), latest.key);
    };
  });
  await assert.rejects(recoveryFile(latest));
  const repaired = await runAutoBackup(false, now + 4 * day);
  assert.equal(repaired.problem, undefined);
  assert.notEqual(repaired.history[0].key, latest.key);
  assert.deepEqual(repaired.history.slice(1), older);
  for (const point of repaired.history) await recoveryFile(point);
  assert.match(await (await recoveryFile(repaired.history[0])).text(), /変更3/);
  await clearRecoveryHistory();
});

// 実際のブラウザと同様に、close() が成功するまで書き込み先には元の内容を残す。
function folderFixture() {
  const files = new Map<string, File>();
  const state = {
    granted: true,
    aborted: 0,
    onWrite: undefined as ((name: string) => void) | undefined,
    onClose: undefined as ((name: string) => void) | undefined,
  };
  const folder = {
    queryPermission: async () => (state.granted ? 'granted' : 'denied'),
    getFileHandle: async (name: string, options?: { create?: boolean }) => {
      if (!files.has(name) && !options?.create) throw new DOMException('Missing file', 'NotFoundError');
      if (!files.has(name)) files.set(name, new File([], name));
      return {
        name,
        getFile: async () => files.get(name),
        createWritable: async () => {
          let pending: Blob;
          return {
            write: async (blob: Blob) => {
              pending = blob;
              state.onWrite?.(name);
            },
            close: async () => {
              files.set(name, new File([pending], name));
              state.onClose?.(name);
            },
            abort: async () => {
              state.aborted++;
            },
          };
        },
      };
    },
  } as unknown as BackupFolder;
  return { files, state, folder };
}

test('only unmodified owned files rotate, and denied folder access never triggers a prompt', async () => {
  await saveBookmark({ url: 'https://auto.example/b', title: 'B', text: 'Text' });
  await enableBackups(true);
  const point = (await runAutoBackup(true)).history[0];
  const archive = await recoveryFile(point);
  const { files, state, folder } = folderFixture();
  let history: Awaited<ReturnType<typeof mirrorBackup>> = [];
  for (let i = 0; i < 4; i++) history = await mirrorBackup(folder, history, archive, String(i));
  assert.equal(history.length, 3);
  assert.equal(files.size, 3);
  assert.deepEqual(await mirrorBackup(folder, history, archive, '3'), history);
  files.delete(history[0].name);
  const previous = history;
  history = await mirrorBackup(folder, history, archive, '3');
  assert.notEqual(history[0].name, previous[0].name);
  assert.deepEqual(history.slice(1), previous.slice(1));
  const name = history[2].name;
  const edited = new File(['do not touch', archive.slice(12)], name, { lastModified: history[2].modified });
  assert.equal(edited.size, history[2].size);
  files.set(name, edited);
  await mirrorBackup(folder, history, archive, '5');
  assert.equal(files.get(name), edited);
  assert.equal(files.size, 4);
  state.granted = false;
  await assert.rejects(mirrorBackup(folder, history, archive, '6'), /Folder access/);
  assert.equal(files.size, 4);
  await clearRecoveryHistory();
});

test('外部フォルダーの容量不足や書き込み中の差し替えで、他のファイルを上書きしない', async () => {
  const { folder, files, state } = folderFixture();
  await clearRecoveryHistory();
  await enableBackups(true);
  const card = await saveBookmark({ url: 'https://auto.example/replace', title: '配布前確認', text: '' });
  let mirrors: Awaited<ReturnType<typeof mirrorBackup>> = [];
  for (let i = 1; i <= 3; i++) {
    await updateMemo(card.id, '版' + i);
    const point = (await runAutoBackup(true, now + i * day)).history[0];
    mirrors = await mirrorBackup(folder, mirrors, await recoveryFile(point), point.hash);
  }
  const oldest = mirrors[2];
  const before = files.get(oldest.name);

  await updateMemo(card.id, '版4');
  const next = (await runAutoBackup(true, now + 4 * day)).history[0];
  const archive = await recoveryFile(next);
  const rotate = () => mirrorBackup(folder, mirrors, archive, next.hash, next.checksum);
  state.onWrite = () => {
    throw new DOMException('保存先がいっぱいです。', 'QuotaExceededError');
  };
  await assert.rejects(rotate(), { name: 'QuotaExceededError' });
  assert.equal(files.get(oldest.name), before);
  assert.equal(state.aborted, 1);

  // サイズと更新時刻を保ったまま、別の有効なバックアップに変わった場合も検出する。
  const replacement = new File([files.get(mirrors[0].name)!], oldest.name, { lastModified: oldest.modified });
  assert.equal(replacement.size, oldest.size);
  state.onWrite = (name) => files.set(name, replacement);
  await assert.rejects(rotate(), /destination changed/);
  assert.equal(state.aborted, 2);
  assert.equal(files.get(oldest.name), replacement);

  // リトライは新しいファイルを作成する。保存直後に差し替わった場合も成功とは扱わない。
  state.onWrite = undefined;
  state.onClose = (name) => files.set(name, replacement);
  await assert.rejects(rotate(), /Unexpected backup content/);
  state.onClose = undefined;
  const renewed = await rotate();
  assert.notEqual(renewed[0].name, oldest.name);
  assert.equal(files.get(oldest.name), replacement);
  assert.equal(await files.get(renewed[0].name)?.text(), await archive.text());
  assert.deepEqual(renewed.slice(1), mirrors.slice(0, 2));
  await clearRecoveryHistory();
});

test('端末内への保存後に中断しても、次回の確認でフォルダーへの保存をやり直す', async (t) => {
  const { folder, files, state } = folderFixture();

  // Node の structuredClone には実ブラウザのフォルダーハンドルがない。
  // 試験用フォルダーだけ参照を維持し、それ以外の状態は通常どおり複製する。
  const clone = globalThis.structuredClone;
  t.mock.method(globalThis, 'structuredClone', (value: any) =>
    value?.folder === folder ? { ...clone({ ...value, folder: undefined }), folder } : clone(value),
  );
  await clearRecoveryHistory();
  await saveBookmark({ url: 'https://auto.example/restart', title: '再起動', text: '' });
  await enableBackups(true);
  await setBackupFolder(folder);

  // 端末内の世代だけが確定し、フォルダー側の処理結果を記録できなかった状態を作る。
  state.granted = false;
  const put = IDBObjectStore.prototype.put;
  t.mock.method(
    IDBObjectStore.prototype,
    'put',
    function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
      if (this.name === 'backups' && args[1] === 'state' && args[0].problem === 'folder')
        throw new DOMException('保存が中断されました。', 'AbortError');
      return put.apply(this, args);
    },
  );
  await assert.rejects(runAutoBackup(false, now), { name: 'AbortError' });
  const interrupted = await backupState();
  assert.equal(interrupted.history.length, 1);
  assert.equal(interrupted.mirrors.length, 0);
  const archive = await recoveryFile(interrupted.history[0]);
  assert.match(await archive.text(), /再起動/);

  state.granted = true;
  const retry = await runAutoBackup(false, now + 1);
  assert.equal(retry.checked, now + 1);
  assert.deepEqual(retry.history, interrupted.history);
  assert.equal(retry.mirrors.length, 1);
  assert.equal(await files.get(retry.mirrors[0].name)?.text(), await archive.text());
  await clearRecoveryHistory();
});
