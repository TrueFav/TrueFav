import { UserError } from './user-error';
import { commitWrites, request } from './indexed-db';
import { scanRecords } from './record-scan';
import { uiText } from './i18n';
import type { Favorite } from './types';
import { indexSavedLink } from './saved-link-index';
import { inProfile, libraryDatabase as db } from './profile-context';
import { isNoteUrl } from './note';
import { readNoteLinks } from './note-bindings';
import { readDaily } from './daily-fields';
import { memoRevisionPrefix, rememberMemo } from './memo-revisions';
import { readingCopyKey } from './reading-copy';
import { deleteDraft } from './memo-drafts';
import { normalizePageImage } from './page-image';
import { normalizeYoutubeChannel } from './validation';
import { indexFileCard } from './local-file-index';
import { notify } from './repository-state';
import { localFileUrl, mergedDate, preferRemote, validatedRecord } from './library-record';
import { undoExpiredArticle } from './article-store';
import {
  canMergeMemos,
  comparePendingMemo,
  memoBase,
  mergedMemo,
  retainBookmarkChoices,
  type MemoBase,
  type PendingMemoConflict,
} from './sync-merge';
import { saveLocalChange, type PendingChange } from './sync-queue';
import { applyRemoteRemoval } from './trash-store';

interface MergeOptions {
  onConflict?: (conflict: PendingMemoConflict) => void;
  onUnverified?: (post: Favorite) => void;
}

// 統合や明示的な選択が済んだら、次に照合するのは今回受信した版。
// 端末にあるメモを選んだ場合も、新しい更新として相手に届ける。
function saveMergedMemo(tx: IDBTransaction, merged: Favorite, local: Favorite, remote: MemoBase) {
  tx.objectStore('posts').put(merged);
  tx.objectStore('pending').put({ id: merged.id, updatedAt: merged.updatedAt, memoBase: remote });
  indexFileCard(tx, merged, local);
  return rememberMemo(tx, merged, local);
}

export async function resolveMemoConflict(
  conflict: PendingMemoConflict,
  choice: 'local' | 'remote',
): Promise<void> {
  const tx = (await db()).transaction(['posts', 'pending', 'meta'], 'readwrite');
  const local = await request<Favorite | undefined>(tx.objectStore('posts').get(conflict.id));
  const edit = await request<PendingChange | undefined>(tx.objectStore('pending').get(conflict.id));
  if (
    !local ||
    local.deletedAt ||
    local.trashedAt ||
    local.updatedAt !== conflict.localUpdatedAt ||
    (local.memo ?? '') !== conflict.localMemo ||
    !edit?.memoBase ||
    edit.updatedAt !== local.updatedAt ||
    (choice !== 'local' && choice !== 'remote')
  ) {
    throw new UserError(
      uiText(
        '確認中に記録が変更されました。開き直してください。',
        'The item changed during review. Reopen it to try again.',
      ),
    );
  }

  // タグの解除は比較画面を開く前に反映済み。確定後の再送まで、編集中に共有していた
  // タグの比較元も維持し、保存先にさらに変更があった場合に復活させない。
  const remote: MemoBase = {
    memo: conflict.remoteMemo,
    updatedAt: conflict.remoteUpdatedAt,
    tags: edit.memoBase.tags,
  };
  const links = readNoteLinks(conflict.remoteNoteLinks, remote.memo);
  if (links) remote.noteLinks = links;
  const daily = readDaily(conflict.remoteDaily, isNoteUrl(local.url));
  if (daily) remote.daily = daily;
  if (local.kind === 'bookmark' && conflict.remoteYoutubeChannel !== undefined)
    remote.youtubeChannel = normalizeYoutubeChannel(local.url, conflict.remoteYoutubeChannel);
  if (local.kind === 'bookmark' && conflict.remotePageImage !== undefined)
    remote.pageImage = normalizePageImage(local.url, conflict.remotePageImage);
  const selected = choice === 'local' ? conflict.localMemo : conflict.remoteMemo;
  await commitWrites(tx, () => {
    const merged = mergedMemo(local, selected, local, remote, edit.memoBase, 'manual');
    return saveMergedMemo(tx, merged, local, remote);
  });
  notify();
}

// 比較結果を1回だけ反映する。通常の新旧判定を続ける場合だけ undefined を返す。
async function mergePendingMemo(
  tx: IDBTransaction,
  local: Favorite,
  remote: Favorite,
  { onConflict, onUnverified }: MergeOptions,
): Promise<boolean | undefined> {
  if (!onConflict || !canMergeMemos(local, remote)) return;
  const pending = tx.objectStore('pending');
  const edit = await request<PendingChange | undefined>(pending.get(local.id));
  if (!edit?.memoBase || edit.updatedAt !== local.updatedAt) return;

  const base = edit.memoBase;
  const decision = comparePendingMemo(local, remote, base, edit.unverifiedMemo);
  switch (decision.kind) {
    case 'compare':
      return;
    case 'keep':
      return false;
    case 'verify':
      onUnverified?.(remote);
      return false;
    case 'conflict': {
      // 共有タグの解除があれば、その保存が確定してから比較画面に新しい版を渡す。
      const { tagUpdate, conflict } = decision;
      if (tagUpdate) {
        // 比較元のメモは待ち行列に残す。タグの変更で過去の本文を履歴に加えない。
        await commitWrites(tx, () => saveLocalChange(tx, tagUpdate, memoBase(local)));
        notify();
      }
      onConflict(conflict);
      return !!tagUpdate;
    }
    case 'merge':
      await commitWrites(tx, () => saveMergedMemo(tx, decision.merged, local, decision.received));
      notify();
      return true;
  }
}

// 受信済みの一覧と同じカードに毎回1件ずつ書き込み用トランザクションを開かない。
// 端末内のカードと同期待ちのIDを同じ時点で読み、時刻だけでなく内容まで照合する。
// 編集・削除の保留中はメモの競合や期限切れの処理があるので、必ず mergeRemote に渡す。
export async function unchangedRemoteIds(remote: ReadonlyMap<string, Favorite>) {
  const same = new Set<string>();
  if (remote.size < 128) return same;
  const tx = (await db()).transaction(['posts', 'pending']);
  const posts = tx.objectStore('posts');
  const total = await request(posts.count());
  if (!total || total > remote.size * 2) return same;
  const pending = new Set(await request(tx.objectStore('pending').getAllKeys()));
  if (pending.size >= total) return same;

  await scanRecords(posts, (local) => {
    if (pending.has(local.id)) return;
    const received = remote.get(local.id);
    if (received && JSON.stringify(received) === JSON.stringify(local)) same.add(local.id);
  });

  // 一致する場合もURLとIDの検査は省かない。画像を含むカードの複製を全件保持しない。
  let batch: Promise<Favorite>[] = [];
  for (const id of same) {
    batch.push(validatedRecord(remote.get(id)!));
    if (batch.length === 32) {
      await Promise.all(batch);
      batch = [];
    }
  }
  await Promise.all(batch);
  return same;
}

// ID順に渡された一組について、画像や未送信のメモを開かずキーだけで確認する。
// 他のカードが多く範囲の末尾まで届かない場合は、必要なIDだけ調べ直す。
async function existingKeys(store: IDBObjectStore, batch: Favorite[]) {
  const range = IDBKeyRange.bound(batch[0].id, batch[batch.length - 1].id);
  const keys = await request(store.getAllKeys(range, batch.length + 1));
  if (keys.length <= batch.length) return new Set(keys);
  return new Set(await Promise.all(batch.map(({ id }) => request(store.getKey(id)))));
}

// メインの初回受信。追加だけをまとめ、手元の編集・ゴミ箱・削除記録の扱いは
// mergeRemote に任せる。呼び出し側は今回追加できたIDだけを通常の比較から除く。
export async function insertMissingRemote(records: readonly Favorite[]): Promise<Set<string>> {
  const incoming: Favorite[] = [];
  const batchSize = 256;
  // URLとIDの照合に非同期の計算があるため、書き込み開始前に検査する。
  for (let i = 0; i < records.length; i += batchSize) {
    incoming.push(...(await Promise.all(records.slice(i, i + batchSize).map(validatedRecord))));
  }
  incoming.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (incoming.some((post, i) => post.id === incoming[i - 1]?.id))
    throw new UserError(uiText('保存先のカードを確認できませんでした。', 'Couldn’t verify the saved card.'));

  const added = new Set<string>();
  const live = incoming.filter((post) => !post.deletedAt && !post.trashedAt);
  try {
    for (let i = 0; i < live.length; i += batchSize) {
      const batch = live.slice(i, i + batchSize);
      const tx = (await db()).transaction(['posts', 'pending', 'meta'], 'readwrite');
      const posts = tx.objectStore('posts');
      const inserted: string[] = [];
      await commitWrites(tx, async () => {
        // 他のタブで保存されたカードは、ここで同じトランザクション内で検出する。
        const [existing, pending] = await Promise.all([
          existingKeys(posts, batch),
          existingKeys(tx.objectStore('pending'), batch),
        ]);
        for (const post of batch) {
          if (existing.has(post.id) || pending.has(post.id)) continue;
          posts.add(post);
          indexSavedLink(tx, post);
          indexFileCard(tx, post);
          inserted.push(post.id);
        }
      });
      for (const id of inserted) added.add(id);
    }
  } finally {
    // 途中で容量不足になった場合も、確定した分の表示を一度だけ更新する。
    if (added.size) notify(undefined, true);
  }
  return added;
}

// 追加プロファイルの初回受信。検証済みのカードをまとめて保存し、
// 受信するたびに一覧全体を暗号化し直すのを避ける。削除記録は通常の処理に任せる。
export async function seedProfile(records: ReadonlyMap<string, Favorite>) {
  if (!inProfile() || !records.size) return false;
  const tx = (await db()).transaction(['posts', 'pending', 'meta'], 'readwrite');
  const posts = tx.objectStore('posts');
  // 通信中にこの端末で編集していたら競合判定を省略しない。
  if ((await request(posts.count())) || (await request(tx.objectStore('pending').count()))) return false;
  await commitWrites(tx, () => {
    for (const post of records.values()) {
      if (post.deletedAt) continue;
      posts.add(post);
      indexSavedLink(tx, post);
      indexFileCard(tx, post);
    }
  });
  notify(undefined, true);
  return true;
}

export async function mergeRemote(input: Favorite, options: MergeOptions = {}): Promise<boolean> {
  const remote = await validatedRecord(input);
  const tx = (await db()).transaction(['posts', 'pending', 'meta'], 'readwrite');
  const posts = tx.objectStore('posts');

  const local = await request<Favorite | undefined>(posts.get(remote.id));
  if (local && options.onConflict) {
    const merged = await mergePendingMemo(tx, local, remote, options);
    if (merged !== undefined) return merged;
  }
  // 長期間オフラインの端末が古いゴミ箱を掃除しても、その間に他端末で
  // 復元・再削除したカードを上書きしない。手動の完全削除は通常の日時順。
  const deletion =
    local?.deletedAt && !remote.deletedAt
      ? await request<PendingChange | undefined>(tx.objectStore('pending').get(remote.id))
      : undefined;
  const expired = deletion && deletion.updatedAt === local?.updatedAt ? deletion.expired : undefined;
  const useRemote = preferRemote(remote, local) || (expired && remote.updatedAt > expired.from);
  if (local) {
    // 手元の旧版を更新した直後は、同期先にだけ登録や解除の指定が残ることもある。
    const preferred = useRemote ? remote : local;
    const repaired = retainBookmarkChoices(preferred, useRemote ? local : remote);
    if (repaired !== preferred) {
      await commitWrites(tx, () => {
        const received = memoBase(remote);
        const merged = mergedMemo(repaired, repaired.memo ?? '', local, received);
        return saveMergedMemo(tx, merged, local, received);
      });
      notify();
      return true;
    }
  }
  if (!useRemote) return false;

  await commitWrites(tx, async () => {
    if (local && !remote.deletedAt) {
      if (local.savedAt !== remote.savedAt) {
        tx.objectStore('meta').delete(memoRevisionPrefix + remote.id);
        tx.objectStore('meta').delete(readingCopyKey(remote.id));
        deleteDraft(tx.objectStore('meta'), `card:${remote.id}`);
      } else await rememberMemo(tx, remote, local);
    }
    // 旧版でメモなどを編集するとファイル情報だけが抜ける。補ったカードは
    // 受信した版とは異なるので、端末で編集したときと同じく次の送信対象にする。
    if (
      remote.kind === 'bookmark' &&
      !remote.deletedAt &&
      !remote.file &&
      remote.url.startsWith(localFileUrl) &&
      local?.kind === 'bookmark' &&
      !local.deletedAt &&
      local.file &&
      local.url === remote.url &&
      local.updatedAt < remote.updatedAt
    ) {
      const repaired = { ...remote, file: local.file, updatedAt: mergedDate(local, remote) };
      indexFileCard(tx, repaired, local);
      saveLocalChange(tx, repaired);
      return;
    }

    if (expired?.article) await undoExpiredArticle(tx, remote.id, expired.article);
    if (remote.deletedAt || remote.trashedAt) await applyRemoteRemoval(tx, remote, local);
    posts.put(remote);
    if (!remote.deletedAt) indexSavedLink(tx, remote);
    indexFileCard(tx, remote, local);
    tx.objectStore('pending').delete(remote.id);
  });

  notify(undefined, true);
  return true;
}
