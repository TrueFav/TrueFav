import { commitWrites, request } from './indexed-db';
import { markFirstSave } from './onboarding-store';
import { scanRecords } from './record-scan';
import type { Bookmark, Favorite } from './types';
import { savedLinkKey } from './saved-link';
import { libraryDatabase as db } from './profile-context';
import { isNoteUrl } from './note';
import { indexFileCard } from './local-file-index';
import { notify } from './repository-state';
import { validatedRecord } from './library-record';
import { saveLocalChange } from './sync-queue';

// 移行元のリンクは表記の違いも照合する。単独メモは従来どおりIDだけで判定する。
// ゴミ箱と削除記録もIDの照合に含める。添付画像はメモリに保持しない。
export async function existingMigrationKeys(links: boolean, posts?: IDBObjectStore) {
  const store = posts ?? (await db()).transaction('posts').objectStore('posts');
  if (!links) return new Set(await request(store.getAllKeys()));
  const keys = new Set<string>();
  await scanRecords(store, (post) => {
    keys.add(post.id);
    if (post.deletedAt || isNoteUrl(post.url)) return;
    const key = savedLinkKey(post.url);
    if (key) keys.add(key);
  });
  return keys;
}

// プレビュー中に別タブや同期から届いたカードは、取り消し対象にも含めない。
// 書き込みと再照合を同じトランザクションにまとめて、確定した新規分だけを返す。
export async function addMigrationCards(cards: Bookmark[], links: boolean, progress: (n: number) => void) {
  const tx = (await db()).transaction(['posts', 'pending', 'meta'], 'readwrite');
  const posts = tx.objectStore('posts');
  const added: Bookmark[] = [];
  await commitWrites(tx, async () => {
    const keys = await existingMigrationKeys(links, posts);
    for (let start = 0; start < cards.length; start += 64) {
      const chunk = cards.slice(start, start + 64);
      for (const card of chunk) {
        const key = links && savedLinkKey(card.url);
        if (keys.has(card.id) || (key && keys.has(key))) continue;
        keys.add(card.id);
        if (key) keys.add(key);
        saveLocalChange(tx, card);
        indexFileCard(tx, card);
        added.push(card);
      }
      // 大きな取り込みで全件分の書き込み要求を同時に保持しない。
      await request(posts.getKey(chunk[0].id));
      progress(start + chunk.length);
    }
  });
  return added;
}

// ファイルからの取り込みは追加のみ。同期時の競合判定は行わない。
export async function importPost(
  input: Favorite,
  origin: 'transfer' | 'personal' = 'transfer',
): Promise<boolean> {
  const item = await validatedRecord(input);
  const tx = (await db()).transaction(['posts', 'pending', 'meta'], 'readwrite');
  const old = await request<Favorite | undefined>(tx.objectStore('posts').get(item.id));
  if (old || item.trashedAt || item.deletedAt) return false;

  await commitWrites(tx, async () => {
    if (origin === 'personal') await markFirstSave(tx);
    saveLocalChange(tx, item);
    indexFileCard(tx, item);
  });
  notify();
  return true;
}
