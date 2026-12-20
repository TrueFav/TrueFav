import { UserError } from './user-error';
import { verifyBackup, writeBackup } from './backup';
import { uiText } from './i18n';
import { trackFile } from './backup-record';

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
};

export type BackupState = {
  enabled: boolean;
  includeShortcuts?: boolean;
  checked?: number;
  history: RecoveryPoint[];
  folder?: BackupFolder;
  mirrors: Mirror[];
  problem?: 'folder' | 'archive';
};

const initial = (): BackupState => ({ enabled: false, history: [], mirrors: [] });
const dbName = 'truefav-recovery';

async function transaction<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore, result: (value: T) => void) => void,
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

      try {
        work(tx.objectStore('backups'), (result) => {
          value = result;
        });
      } catch (error) {
        // 履歴の更新を予約できなかった場合、先に予約した旧世代の削除も取り消す。
        failure = error;
        tx.abort();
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
function saveState(state: BackupState, add?: { key: string; file: Blob }, remove: RecoveryPoint[] = []) {
  return transaction<BackupState>('readwrite', (store, done) => {
    if (add) store.add(add.file, add.key);
    for (const old of remove) store.delete(old.key);
    store.put(state, 'state');
    done(state);
  });
}

export async function recoveryFile(point: RecoveryPoint) {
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
  const { checksum, count, articles } = await verifyBackup(file);
  if (
    (point.checksum && point.checksum !== checksum) ||
    point.count !== count ||
    point.articles !== articles
  ) {
    throw unavailable();
  }
  return file;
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

export function enableBackups(enabled: boolean) {
  return exclusive(async () => {
    const state = await backupState();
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
    return saveState(initial(), undefined, state.history);
  });
}

// 外部で編集するとサイズと日時が変わらないこともある。前回の内容も照合する。
async function matchesMirror(file: File, slot: Mirror) {
  if (!slot.checksum || file.lastModified !== slot.modified || file.size !== slot.size) return false;
  const result = await verifyBackup(file).catch(() => undefined);
  return result?.checksum === slot.checksum;
}

async function ownedFile(folder: BackupFolder, slot: Mirror) {
  if (!slot.checksum || !/^truefav-[a-f0-9-]{36}\.jsonl$/.test(slot.name)) return;
  const handle = await folder.getFileHandle(slot.name).catch((error: DOMException) => {
    if (error.name !== 'NotFoundError') throw error;
  });
  if (!handle) return;

  if (await matchesMirror(await handle.getFile(), slot)) return handle;
}

export async function mirrorBackup(
  folder: BackupFolder,
  mirrors: Mirror[],
  archive: Blob,
  hash: string,
  expectedChecksum?: string,
) {
  if ((await folder.queryPermission({ mode: 'readwrite' })) !== 'granted')
    throw new Error('Folder access required');

  if (mirrors[0]?.hash === hash) {
    if (await ownedFile(folder, mirrors[0])) return mirrors;

    // 最新のコピーだけを作り直す。古い世代はそのまま残す。
    mirrors = mirrors.slice(1);
  }

  // 上書きできるのは、TrueFav が作ったと確認できた最も古いファイルだけ。
  const oldest = mirrors[LIMIT - 1];
  const owned = oldest && (await ownedFile(folder, oldest));
  const handle =
    owned ?? (await folder.getFileHandle('truefav-' + crypto.randomUUID() + '.jsonl', { create: true }));
  const expected = expectedChecksum ?? (await verifyBackup(archive)).checksum;

  const stream = await handle.createWritable();
  try {
    await stream.write(archive);

    // close() で一時ファイルを確定する直前に、元のファイルが変更されていないか調べる。
    // 新規作成の場合も、ほかの処理が書き込んでいたら置き換えない。
    const original = await handle.getFile();
    const unchanged = owned ? await matchesMirror(original, oldest) : original.size === 0;
    if (!unchanged) throw new Error('Backup destination changed during write');

    await stream.close();
  } catch (error) {
    await stream.abort().catch(() => {});
    throw error;
  }

  const file = await handle.getFile();
  const { checksum } = await verifyBackup(file);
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

    const parts: Blob[] = [];
    let hash = '';
    state.checked = now;
    const previous = state.history[0];
    let file: Blob | undefined;
    const receipt = state.folder ? trackFile('folder') : undefined;

    try {
      const stats = await writeBackup(
        async (part) => {
          parts.push(part);
        },
        undefined,
        (value) => {
          hash = value;
        },
        undefined,
        { includeShortcuts: state.includeShortcuts, record: receipt?.record },
      );

      // 空のライブラリで過去のバックアップを押し出さない。
      if (!stats.count) {
        state.checked = undefined;
        return await saveState(state);
      }

      // 内容に変更がなくても最新のバックアップが読めるか確認する。
      // 壊れていればその世代だけを作り直す。
      const same = previous?.hash === hash;
      if (same) file = await recoveryFile(previous).catch(() => undefined);

      if (!file) {
        file = new Blob(parts, { type: 'application/x-ndjson' });
        const { checksum } = await verifyBackup(file);
        const key = crypto.randomUUID();
        const history = [
          { key, at: now, hash, checksum, size: file.size, ...stats },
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
