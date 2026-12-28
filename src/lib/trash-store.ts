import { articleVersionKey, changeArticle } from './article-store';
import { dropCardPreferences } from './card-local';
import { commitWrites, request } from './indexed-db';
import { localFileUrl, nextDate } from './library-record';
import { dropLocalFile } from './local-file-index';
import { dropMcpHistory } from './mcp-changes';
import { isNoteUrl } from './note';
import { libraryDatabase as db } from './profile-context';
import { dropRecentCards } from './recent-cards';
import { clearReadingPosition } from './reading-position';
import { notify } from './repository-state';
import { indexSavedLink } from './saved-link-index';
import { memoBase } from './sync-merge';
import { saveLocalChange, type PendingChange } from './sync-queue';
import type { Bookmark, Favorite } from './types';
import { deletionMarker } from './validation';

export const TRASH_TTL = 30 * 86_400_000;

export function expiredInTrash(post: Favorite, now = Date.now()) {
  return !!post.trashedAt && Date.parse(post.trashedAt) + TRASH_TTL <= now;
}

export type TrashAction = 'move' | 'restore' | 'purge' | 'expire';

function canChangeTrash(item: Favorite, action: TrashAction | 'delete', now: number) {
  if (item.deletedAt) return false;
  switch (action) {
    case 'move':
      return !item.trashedAt;
    case 'restore':
      return !!item.trashedAt && !expiredInTrash(item, now);
    case 'expire':
      return expiredInTrash(item, now);
    case 'purge':
      return !!item.trashedAt;
    case 'delete':
      return true; // 保守用の完全削除だけはゴミ箱を経由しない。
  }
}

// 完全削除の後始末は端末操作と同期受信で共用する。URLを失う前のカードで索引を消す。
// カード本体と送信待ちの扱いは、削除を発行した側と受け取った側で異なる。
async function removeContent(
  tx: IDBTransaction,
  { id, kind }: Pick<Favorite, 'id' | 'kind'>,
  deletedAt: string,
  original?: Favorite,
) {
  await dropCardPreferences(tx, id);
  if (original) indexSavedLink(tx, original, true);
  if (kind !== 'bookmark') return;
  dropLocalFile(tx, id);
  if (original && (original.url.startsWith(localFileUrl) || isNoteUrl(original.url))) return;
  return changeArticle(tx, id, undefined, deletedAt);
}

// 配列で保存している履歴は1件ずつ読み直さず、まとめて更新する。
async function removeHistory(tx: IDBTransaction, hidden: ReadonlySet<string>, removed: ReadonlySet<string>) {
  for (const id of hidden) clearReadingPosition(tx.objectStore('meta'), id);
  await dropRecentCards(tx.objectStore('meta'), hidden);
  await dropMcpHistory(tx, removed);
}

export async function applyRemoteRemoval(tx: IDBTransaction, remote: Favorite, local?: Favorite) {
  if (remote.deletedAt) await removeContent(tx, remote, remote.deletedAt, local);
  if (!local || (!remote.deletedAt && !remote.trashedAt)) return;
  const hidden = new Set([remote.id]);
  await removeHistory(tx, hidden, remote.deletedAt ? hidden : new Set());
}

// 取り込み直後の版だけを取り消せる。同日時の別端末での変更と追加された本文も保護する。
async function unchangedImport(tx: IDBTransaction, item: Favorite, original?: Bookmark) {
  if (!original || item.updatedAt !== original.updatedAt || (item.attachments && !original.attachments))
    return false;
  if (JSON.stringify(item) !== JSON.stringify(original)) return false;
  return (await request(tx.objectStore('meta').getKey(articleVersionKey(item.id)))) === undefined;
}

async function deleteLocal(tx: IDBTransaction, item: Favorite, updatedAt: string, expired: boolean) {
  const { id, kind } = item;
  const article = await removeContent(tx, item, updatedAt, item);
  const deletion: PendingChange = { id, updatedAt };
  // 期限切れの後で別の端末による復元を受信したときだけ、削除前の版を参照する。
  if (expired) deletion.expired = { from: item.updatedAt, article };
  tx.objectStore('posts').put(deletionMarker(kind, id, updatedAt));
  tx.objectStore('pending').put(deletion);
}

type Guard = (tx: IDBTransaction, item: Favorite) => Promise<boolean>;

async function changeTrash(
  ids: string[],
  action: TrashAction | 'delete',
  revisions?: ReadonlyMap<string, string>,
  now = Date.now(),
  guard?: Guard,
) {
  const tx = (await db()).transaction(['posts', 'pending', 'meta'], 'readwrite');
  const store = tx.objectStore('posts');
  const removed = new Set<string>();
  const hidden = new Set<string>();
  let changed = 0;

  await commitWrites(tx, async () => {
    const unique = [...new Set(ids)];
    for (let i = 0; i < unique.length; i += 64) {
      await Promise.all(
        unique.slice(i, i + 64).map(async (id) => {
          const item = await request<Favorite | undefined>(store.get(id));
          // 別タブですでに復元・再削除したカードを、古い画面から変更しない。
          if (!item || (revisions && revisions.get(id) !== item.updatedAt)) return;
          if (!canChangeTrash(item, action, now)) return;
          if (guard && !(await guard(tx, item))) return;

          const updatedAt = nextDate(item.updatedAt);
          if (action === 'move' || action === 'restore') {
            if (action === 'move') item.trashedAt = new Date(now).toISOString();
            else delete item.trashedAt;
            await saveLocalChange(tx, { ...item, updatedAt }, memoBase(item));
          } else {
            await deleteLocal(tx, item, updatedAt, action === 'expire');
            removed.add(id);
          }
          if (action !== 'restore') hidden.add(id);
          changed++;
        }),
      );
    }
    await removeHistory(tx, hidden, removed);
  });

  if (changed) notify();
  return changed;
}

// 取り込み取り消しやプロファイル間の移動では、本文や下書きも同じ取引内で照合する。
export function trashIfUnchanged(ids: string[], guard: Guard) {
  return changeTrash(ids, 'move', undefined, Date.now(), guard);
}

export function undoMigration(added: readonly Bookmark[]) {
  const originals = new Map(added.map((card) => [card.id, card]));
  return trashIfUnchanged([...originals.keys()], (tx, item) =>
    unchangedImport(tx, item, originals.get(item.id)),
  );
}

export function updateTrash(items: Favorite[], action: TrashAction, now = Date.now()) {
  const revisions = new Map(items.map((item) => [item.id, item.updatedAt]));
  return changeTrash(
    items.map((item) => item.id),
    action,
    revisions,
    now,
  );
}

export async function removePosts(ids: string[]): Promise<void> {
  await changeTrash(ids, 'delete');
}
