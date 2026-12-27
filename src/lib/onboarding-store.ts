import { commitWrites, request } from './indexed-db';
import { inProfile, libraryDatabase } from './profile-context';

// 共有や拡張の右クリックでは、一覧が開く前に最初の保存が完了する。
// カードと同じ取引で、本文・URL・識別子を含まない合図だけを端末に残す。
const key = 'first-personal-save';

export async function markFirstSave(tx: IDBTransaction) {
  if (inProfile()) return;
  const store = tx.objectStore('posts');
  // 全件数の集計を避ける。ゴミ箱や削除済みの記録があれば既存の一覧。
  if ((await request(store.openKeyCursor())) === null) tx.objectStore('meta').put(true, key);
}

export async function readFirstSave(): Promise<boolean> {
  if (inProfile()) return false;
  try {
    const tx = (await libraryDatabase()).transaction('meta', 'readwrite');
    const store = tx.objectStore('meta');
    if ((await request(store.get(key))) !== true) return false;
    await commitWrites(tx, () => {
      store.delete(key);
    });
    return true;
  } catch {
    // 案内を読めない場合でも、カードはそのまま使える。
    return false;
  }
}
