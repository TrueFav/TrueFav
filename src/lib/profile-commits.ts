// 通常のIndexedDBには触れない。暗号化したプロファイルを開いた画面だけが保存処理を登録する。
interface Vault {
  write: () => Promise<void>;
  pending: Set<Promise<void>>;
  tail: Promise<void>;
  queued: boolean;
}
const vaults = new WeakMap<IDBDatabase, Vault>();

export function bindVault(db: IDBDatabase, write: Vault['write']) {
  const vault: Vault = { write, pending: new Set(), tail: Promise.resolve(), queued: false };
  vaults.set(db, vault);
  return (tx: IDBTransaction) => {
    if (tx.mode !== 'readwrite') return;
    const finished = new Promise<void>((resolve) => {
      // oncompleteで確定後の保存を予約するまで、ロック側で待てるようにする。
      const done = () => queueMicrotask(resolve);
      tx.addEventListener('complete', done);
      tx.addEventListener('abort', done);
    });
    vault.pending.add(finished);
    void finished.then(() => vault.pending.delete(finished));
  };
}

// 暗号化中に複数の変更が確定したら、次の1回でまとめて保存する。
export async function persistVault(db: IDBDatabase) {
  const vault = vaults.get(db);
  if (!vault) return;
  if (!vault.queued) {
    vault.queued = true;
    vault.tail = vault.tail.then(async () => {
      vault.queued = false;
      try {
        await vault.write();
      } catch (error) {
        // メモリだけに残った変更を次の操作で保存したり、失敗を成功扱いしたりしない。
        db.close();
        throw error;
      }
    });
  }
  await vault.tail;
}

export async function awaitVault(db: IDBDatabase) {
  const vault = vaults.get(db);
  if (!vault) return;
  for (;;) {
    await Promise.all(vault.pending);
    const tail = vault.tail;
    await tail;
    if (!vault.pending.size && tail === vault.tail) return;
  }
}
