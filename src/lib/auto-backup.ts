import { UserError } from './user-error';
import { verifyBackup, writeBackup } from './backup';
import { uiText } from './i18n';
import { trackFile } from './backup-record';
import { decryptBackup, encryptBackup, writeEncryptedBackup, type BackupKey } from './encrypted-backup';
import { deriveProfileKey, openProfile, profileSalt, sealProfile } from './profile-crypto';

// 復元用の履歴は、普段使うライブラリとは別のデータベースに保存する。
// 履歴、設定、保存先のフォルダー情報はこのブラウザにだけ残し、同期しない。
const DAY = 86_400_000;
const LIMIT = 3;

export type BackupFolder = FileSystemDirectoryHandle & {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
};

type Mirror = { hash: string; checksum?: string; name: string; size: number; modified: number };

export type RecoveryPoint = {
  key: string;
  at: number;
  size: number;
  count: number;
  articles: number;
  hash: string;
  checksum?: string;
  encrypted?: true;
};

export type BackupState = {
  enabled: boolean;
  includeShortcuts?: boolean;
  checked?: number;
  history: RecoveryPoint[];
  folder?: BackupFolder;
  mirrors: Mirror[];
  problem?: 'folder' | 'archive';
  protection?: { id: string; salt: string; proof: string };
  revision?: string;
};

const initial = (): BackupState => ({ enabled: false, history: [], mirrors: [] });
const dbName = 'truefav-recovery';

// 自動バックアップ専用の鍵はこの画面でのみ保持する。パスワードも鍵も保存しない。
let active: BackupKey | undefined;
let activation = 0;

export function lockRecovery() {
  active = undefined;
  ++activation;
}

if (typeof window !== 'undefined') window.addEventListener('pagehide', lockRecovery);

export function recoveryLocked(state: BackupState) {
  if (!state.protection) return state.history.some((point) => point.encrypted);
  return !active || active.id !== state.protection.id || active.salt !== state.protection.salt;
}

function locked() {
  return new UserError(
    uiText(
      '自動バックアップのロックを解除できません。設定時のパスワードを確認してください。',
      'Could not unlock automatic backups. Check the password used during setup.',
    ),
  );
}

async function transaction<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore, result: (value: T) => void, fail: (error: unknown) => void) => void,
) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('backups');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('backups', mode);
      let value: T;
      let failure: unknown;
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(failure ?? tx.error ?? new Error('IDB transaction aborted'));

      const fail = (error: unknown) => {
        failure = error;
        tx.abort();
      };
      try {
        work(
          tx.objectStore('backups'),
          (result) => {
            value = result;
          },
          fail,
        );
      } catch (error) {
        // 履歴の更新を予約できなかった場合、先に予約した旧世代の削除も取り消す。
        fail(error);
      }
    });
  } finally {
    db.close();
  }
}

export function backupState() {
  return transaction<BackupState>('readonly', (store, done) => {
    const req = store.get('state');
    req.onsuccess = () => done(req.result ?? initial());
  });
}

// 履歴だけが残ったり、履歴にないファイルが残ったりしないよう、同時に更新する。
async function saveState(
  state: BackupState,
  add?: { key: string; file: Blob },
  remove: RecoveryPoint[] = [],
  migration?: Map<string, Blob>,
) {
  const revision = crypto.randomUUID();
  await transaction<void>('readwrite', (store, done, fail) => {
    const current = store.get('state');
    current.onsuccess = () => {
      try {
        // ほかのタブが暗号化を始めた後、古い設定で平文の世代に戻さない。
        if (current.result?.revision !== state.revision) throw new Error('Backup settings changed');
        if (add) store.add(add.file, add.key);
        for (const old of remove) store.delete(old.key);
        if (migration) for (const [key, file] of migration) store.put(file, key);
        store.put({ ...state, revision }, 'state');
        done();
      } catch (error) {
        fail(error);
      }
    };
  });
  state.revision = revision;
  return state;
}

async function loadCopy(point: RecoveryPoint) {
  const key = active;
  if (point.encrypted && !key) throw locked();
  const file = await transaction<Blob>('readonly', (store, done) => {
    const req = store.get(point.key);
    req.onsuccess = () => done(req.result);
  });

  const unavailable = () =>
    new UserError(
      uiText(
        'このバックアップを読み込めません。別の世代をお試しください。',
        'Cannot read this backup. Try another copy.',
      ),
    );

  if (!file || file.size !== point.size) throw unavailable();
  const clear = point.encrypted ? await decryptBackup(file, key!) : file;
  const { checksum, count, articles } = await verifyBackup(clear);
  if (
    (point.checksum && point.checksum !== checksum) ||
    point.count !== count ||
    point.articles !== articles
  ) {
    throw unavailable();
  }
  if (point.encrypted && key !== active) throw locked();
  return { clear, file };
}

export async function recoveryFile(point: RecoveryPoint) {
  return (await loadCopy(point)).clear;
}

// 復元・検査では復号しても、ダウンロードとフォルダーへの出力は必ず暗号化したままにする。
export async function recoveryArchive(point: RecoveryPoint) {
  return (await loadCopy(point)).file;
}

// 複数のタブから同時に設定やバックアップの世代を更新しないようにする。
let queue = Promise.resolve();

async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks)
    return await navigator.locks.request(dbName, { mode: 'exclusive' }, fn);

  // Web Locks が使えない場合は、この画面内で順番に実行する。
  const result = queue.then(fn);
  queue = result.then(
    () => {},
    () => {},
  );
  return result;
}

// 設定前の全世代を暗号化し、復号・照合が完了してから一度の書き込みで置き換える。
export function encryptRecovery(password: string) {
  const attempt = ++activation;
  return exclusive(async () => {
    const state = await backupState();
    if (state.protection || password.trim().length < 12 || password.length > 1024) throw locked();
    const id = crypto.randomUUID();
    const salt = profileSalt();
    const key = await deriveProfileKey(id, password, salt);
    const secret = { key, salt, id };
    const copies = new Map<string, Blob>();
    for (const point of state.history) {
      if (attempt !== activation || point.encrypted) throw locked();
      const plain = await recoveryFile(point);
      const archived = await encryptBackup(plain, secret);
      const verified = await verifyBackup(await decryptBackup(archived, secret));
      const checksum = point.checksum ?? (await verifyBackup(plain)).checksum;
      if (verified.checksum !== checksum) throw new Error('Failed to validate encrypted history');
      copies.set(point.key, archived);
      point.size = archived.size;
      point.checksum = checksum;
      point.encrypted = true;
    }
    state.protection = { id, salt, proof: await sealProfile(key, 'truefav:recovery:1:' + id, salt) };
    // 旧JSONLの上書き許可を引き継がない。次回から新規の暗号化ファイルを作る。
    state.mirrors = [];
    state.checked = undefined;
    if (attempt !== activation) throw locked();
    await saveState(state, undefined, [], copies);
    if (attempt !== activation) throw locked();
    active = secret;
  });
}

export function unlockRecovery(password: string) {
  const attempt = ++activation;
  return exclusive(async () => {
    const state = await backupState();
    if (!state.protection || !password || password.length > 1024) throw locked();
    const { id, salt, proof } = state.protection;
    const key = await deriveProfileKey(id, password, salt);
    const verified = await openProfile(key, 'truefav:recovery:1:' + id, proof).catch(() => undefined);
    if (attempt !== activation || verified !== salt || state.history.some((point) => !point.encrypted))
      throw locked();
    active = { key, id, salt };
  });
}

export function enableBackups(enabled: boolean) {
  return exclusive(async () => {
    const state = await backupState();
    if (enabled && recoveryLocked(state)) throw locked();
    state.enabled = enabled;
    state.checked = undefined;
    state.problem = undefined;

    // 自動保存を止めても、作成済みのバックアップは消さない。
    if (!enabled) {
      delete state.folder;
      delete state.includeShortcuts;
      state.mirrors = [];
    }
    return saveState(state);
  });
}

export function setBackupFolder(folder?: BackupFolder) {
  return exclusive(async () => {
    const state = await backupState();
    if (!state.enabled) return state;

    if (!folder || !state.folder || !(await folder.isSameEntry(state.folder))) state.mirrors = [];
    state.folder = folder;
    state.checked = undefined;
    state.problem = undefined;
    return saveState(state);
  });
}

export function setBackupShortcuts(include: boolean) {
  return exclusive(async () => {
    const state = await backupState();
    if (!state.enabled) return state;
    if (include) state.includeShortcuts = true;
    else delete state.includeShortcuts;
    state.checked = undefined;
    return saveState(state);
  });
}

export function clearRecoveryHistory() {
  return exclusive(async () => {
    const state = await backupState();
    const reset = await saveState({ ...initial(), revision: state.revision }, undefined, state.history);
    lockRecovery();
    return reset;
  });
}

// 外部で編集するとサイズと日時が変わらないこともある。前回の内容も照合する。
async function matchesMirror(file: File, slot: Mirror, secret?: BackupKey) {
  if (!slot.checksum || file.lastModified !== slot.modified || file.size !== slot.size) return false;
  const result = await verifyArchive(file, secret).catch(() => undefined);
  return result?.checksum === slot.checksum;
}

async function verifyArchive(file: Blob, secret?: BackupKey) {
  return verifyBackup(secret ? await decryptBackup(file, secret) : file);
}

async function ownedFile(folder: BackupFolder, slot: Mirror, secret?: BackupKey) {
  const pattern = secret ? /^truefav-[a-f0-9-]{36}\.tfbackup$/ : /^truefav-[a-f0-9-]{36}\.jsonl$/;
  if (!slot.checksum || !pattern.test(slot.name)) return;
  const handle = await folder.getFileHandle(slot.name).catch((error: DOMException) => {
    if (error.name !== 'NotFoundError') throw error;
  });
  if (!handle) return;

  if (await matchesMirror(await handle.getFile(), slot, secret)) return handle;
}

export async function mirrorBackup(
  folder: BackupFolder,
  mirrors: Mirror[],
  archive: Blob,
  hash: string,
  expectedChecksum?: string,
  secret?: BackupKey,
) {
  if ((await folder.queryPermission({ mode: 'readwrite' })) !== 'granted')
    throw new Error('Folder access required');

  if (mirrors[0]?.hash === hash) {
    if (await ownedFile(folder, mirrors[0], secret)) return mirrors;

    // 最新のコピーだけを作り直す。古い世代はそのまま残す。
    mirrors = mirrors.slice(1);
  }

  // 上書きできるのは、TrueFav が作ったと確認できた最も古いファイルだけ。
  const oldest = mirrors[LIMIT - 1];
  const owned = oldest && (await ownedFile(folder, oldest, secret));
  const extension = secret ? '.tfbackup' : '.jsonl';
  const handle =
    owned ?? (await folder.getFileHandle('truefav-' + crypto.randomUUID() + extension, { create: true }));
  const expected = expectedChecksum ?? (await verifyArchive(archive, secret)).checksum;

  const stream = await handle.createWritable();
  try {
    await stream.write(archive);

    // close() で一時ファイルを確定する直前に、元のファイルが変更されていないか調べる。
    // 新規作成の場合も、ほかの処理が書き込んでいたら置き換えない。
    const original = await handle.getFile();
    const unchanged = owned ? await matchesMirror(original, oldest, secret) : original.size === 0;
    if (!unchanged) throw new Error('Backup destination changed during write');

    await stream.close();
  } catch (error) {
    await stream.abort().catch(() => {});
    throw error;
  }

  const file = await handle.getFile();
  const { checksum } = await verifyArchive(file, secret);
  // 別の正常な JSONL に差し替わった場合も、次の上書き対象に登録しない。
  if (checksum !== expected || file.size !== archive.size) throw new Error('Unexpected backup content');
  return [
    { hash, checksum, name: handle.name, size: file.size, modified: file.lastModified },
    ...mirrors,
  ].slice(0, LIMIT);
}

export function runAutoBackup(force = false, now = Date.now()) {
  return exclusive(async () => {
    const state = await backupState();

    // 通常は1日おき、エラー後は1時間おきに確認する。手動実行では待ち時間を省く。
    if (
      !state.enabled ||
      (!force &&
        state.checked &&
        now >= state.checked &&
        now - state.checked < (state.problem ? 3_600_000 : DAY))
    )
      return state;

    if (recoveryLocked(state)) {
      if (force) throw locked();
      return state;
    }
    const secret = state.protection ? active : undefined;
    const parts: Blob[] = [];
    let hash = '';
    state.checked = now;
    const previous = state.history[0];
    let file: Blob | undefined;
    const receipt = state.folder ? trackFile('folder') : undefined;

    try {
      const write = async (part: Blob) => {
        parts.push(part);
      };
      const fingerprint = (value: string) => {
        hash = value;
      };
      const options = { includeShortcuts: state.includeShortcuts, record: receipt?.record };
      const stats = secret
        ? await writeEncryptedBackup(secret, write, undefined, fingerprint, options)
        : await writeBackup(write, undefined, fingerprint, undefined, options);

      // 空のライブラリで過去のバックアップを押し出さない。
      if (!stats.count) {
        state.checked = undefined;
        return await saveState(state);
      }

      // 内容に変更がなくても最新のバックアップが読めるか確認する。
      // 壊れていればその世代だけを作り直す。
      const same = previous?.hash === hash;
      if (same && !!previous.encrypted === !!secret)
        file = await recoveryArchive(previous).catch(() => undefined);

      if (!file) {
        file = new Blob(parts, { type: secret ? 'application/octet-stream' : 'application/x-ndjson' });
        const { checksum } = await verifyArchive(file, secret);
        const key = crypto.randomUUID();
        const history: RecoveryPoint[] = [
          { key, at: now, hash, checksum, size: file.size, ...stats, ...(secret && { encrypted: true }) },
          ...state.history.slice(same ? 1 : 0),
        ];

        // 新しい世代の保存、履歴の更新、古い世代の削除をまとめて確定する。
        const updated = { ...state, problem: undefined, history: history.slice(0, LIMIT) };
        // フォルダーへの保存もある場合、ここでタブが閉じると外部のコピーは古いまま。
        // 最後まで終わるまでは次回の確認を1日待たせない。
        if (state.folder) updated.checked = undefined;
        await saveState(updated, { key, file }, same ? [previous] : history.slice(LIMIT));
        if (!state.folder) return updated;
        state.history = updated.history;
        state.revision = updated.revision;
      }
    } catch {
      state.problem = 'archive';
      return saveState(state);
    }

    // 先にブラウザ内の保存を完了させておくと、フォルダーへの書き込みに失敗しても復元できる。
    if (state.folder) {
      try {
        const previousMirror = state.mirrors[0];
        state.mirrors = await mirrorBackup(
          state.folder,
          state.mirrors,
          file,
          hash,
          state.history[0].checksum,
          secret,
        );
        if (state.mirrors[0] !== previousMirror) await receipt?.completed();
      } catch {
        state.problem = 'folder';
        return saveState(state);
      }
    }

    state.problem = undefined;
    return saveState(state);
  });
}
