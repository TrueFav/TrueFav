// 復元用の履歴は、普段使うライブラリとは別のデータベースに保存する。
// 履歴、設定、保存先のフォルダー情報はこのブラウザにだけ残し、同期しない。
// 自動バックアップの実行を外しても、保存先の照合と過去の履歴の読み取りは使える。
import { rememberProfileBackup } from './profile-backup';
import { inProfile, openedProfile } from './profile-context';

export type BackupFolder = FileSystemDirectoryHandle & {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
};

export type Mirror = { hash: string; checksum?: string; name: string; size: number; modified: number };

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

export const initialBackupState = (): BackupState => ({ enabled: false, history: [], mirrors: [] });
// メインの既存履歴には触れず、保存先・暗号化設定・3世代を一覧ごとに管理する。
export function recoveryDatabaseName() {
  if (!inProfile()) return 'truefav-recovery';
  const profile = openedProfile();
  if (!profile) throw new Error('Profile locked');
  return 'truefav-recovery-' + profile.id;
}

async function transaction<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore, result: (value: T) => void, fail: (error: unknown) => void) => void,
) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(recoveryDatabaseName(), 1);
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
    req.onsuccess = () => done(req.result ?? initialBackupState());
  });
}

// 履歴だけが残ったり、履歴にないファイルが残ったりしないよう、同時に更新する。
export async function saveBackupState(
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
  // ロック中の表示には日時と暗号化の有無だけを残す。控えの失敗で履歴の確定を取り消さない。
  const profile = openedProfile();
  if (profile) {
    const point = state.history[0];
    await rememberProfileBackup(profile.id, {
      automatic: point ? { at: point.at, encrypted: !!point.encrypted } : null,
    }).catch(() => {});
  }
  return state;
}

// ファイルを復元や出力に使う前に、呼び出し元でロックと内容の検査を行う。
export function readStoredBackup(point: RecoveryPoint) {
  return transaction<Blob | undefined>('readonly', (store, done) => {
    const req = store.get(point.key);
    req.onsuccess = () => done(req.result);
  });
}

// 複数のタブから同時に設定やバックアップの世代を更新しないようにする。
let queue = Promise.resolve();

export async function exclusiveRecovery<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks)
    return await navigator.locks.request(recoveryDatabaseName(), { mode: 'exclusive' }, fn);

  // Web Locks が使えない場合は、この画面内で順番に実行する。
  const result = queue.then(fn);
  queue = result.then(
    () => {},
    () => {},
  );
  return result;
}
