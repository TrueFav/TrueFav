// この端末だけで使う表示設定と編集中の下書き。同期・復元用のカードには含めない。
import { dropCardPin } from './pins';
import { commitWrites, request } from './indexed-db';
import { mainDatabase } from './profile-context';
import { memoRevisionPrefix } from './memo-revisions';
import { readingCopyKey } from './reading-copy';
import { deleteDraft } from './memo-drafts';

// 旧クイック検索で記録した集計だけを消す。最近開いたカードと保存済みの検索は残す。
export async function removeLegacySearchRanking() {
  const key = 'truefav:quick-search:ranking';
  const db = await mainDatabase();
  if (!(await request(db.transaction('meta').objectStore('meta').getKey(key)))) return;
  const tx = db.transaction('meta', 'readwrite');
  await commitWrites(tx, () => {
    tx.objectStore('meta').delete(key);
  });
}

export { cardPinPrefix, listCardPins, setCardPin } from './pins';

// 未保存の原稿はカードとは別に扱う。同期キューや検索索引、バックアップに入れない。
export { changeMemoDraft, readMemoDraft, draftKey, type DraftTarget, type MemoDraft } from './memo-drafts';

// ゴミ箱にある間は元に戻せるよう残す。完全に削除する場合だけ同じ取引で取り除く。
export function dropCardPreferences(tx: IDBTransaction, id: string) {
  const meta = tx.objectStore('meta');
  deleteDraft(meta, `card:${id}`);
  meta.delete(memoRevisionPrefix + id);
  meta.delete(readingCopyKey(id));
  return dropCardPin(tx, id);
}
