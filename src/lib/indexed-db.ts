import { UserError } from './user-error';
import { persistVault } from './profile-commits';
import { uiText } from './i18n';

// リクエスト単体の完了と、書き込み全体の確定は別々に待つ。
export const request = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

// 個々の書き込みが成功しても、確定前に処理全体が取り消されることがある。
// 画面への通知は、この Promise が完了してから行う。
const complete = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    // 個々のリクエストの error イベントでは、まだ tx.error が設定されていない。
    tx.onabort = () => reject(tx.error ?? new UserError(uiText('保存できませんでした。', 'Couldn’t save.')));
  });

// put 等がリクエストを作る前に例外を投げると、先に予約した変更は自動で取り消されない。
// 最初の書き込みから確定までをまとめて扱い、失敗時は元のエラーを呼び出し元に返す。
export async function commitWrites(tx: IDBTransaction, write: () => void | Promise<void>) {
  const done = complete(tx);
  try {
    await write();
    await done;
    if (tx.mode === 'readwrite') await persistVault(tx.db);
  } catch (error) {
    try {
      tx.abort();
    } catch {
      // IndexedDB がすでに中止している場合は、もう一度中止できない。
    }
    await done.catch(() => {});
    throw error;
  }
}
