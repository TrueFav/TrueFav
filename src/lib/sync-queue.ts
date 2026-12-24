import { articleChangeKey } from './article-store';
import { commitWrites, request } from './indexed-db';
import { libraryDatabase as db } from './profile-context';
import { scanRecords } from './record-scan';
import { indexSavedLink } from './saved-link-index';
import { rememberMemo } from './memo-revisions';
import { memoBase, type MemoBase, type PendingMemoConflict } from './sync-merge';
import { SYNC_SUMMARY_KEY, type SyncSummary } from './sync-changes';
import type { Favorite } from './types';
import { normalizePost } from './validation';

// pending には2種類の行がある。利用者の変更は送信し、全件照合だけの行は一致を確認すれば消せる。
export interface PendingChange {
  id: string;
  updatedAt: string;
  // 起動時に照合のためだけに追加した行。端末で編集・削除した版には引き継がない。
  recheck?: true;
  memoBase?: MemoBase;
  unverifiedMemo?: MemoBase;
  // 自動削除を送る前に、ほかの端末で元のゴミ箱の版が変わっていないか確認する。
  expired?: { from: string; article?: string };
}

function recheckOnly(row: PendingChange) {
  return row.recheck === true && !row.memoBase && !row.unverifiedMemo && !row.expired;
}

// 送信前に何度編集しても、比較するのは最初の編集前のメモ。比較元は端末内にだけ残す。
export async function queueEdit(tx: IDBTransaction, edit: PendingChange) {
  const pending = tx.objectStore('pending');
  const earlier = await request<PendingChange | undefined>(pending.get(edit.id));
  if (earlier?.memoBase) edit.memoBase = earlier.memoBase;
  if (earlier?.unverifiedMemo) edit.unverifiedMemo = earlier.unverifiedMemo;
  pending.put(edit);
}

// カードと同期待ちの版を同じトランザクションで更新し、片方だけ残るのを防ぐ。
export function saveLocalChange(tx: IDBTransaction, item: Favorite, before?: MemoBase) {
  tx.objectStore('posts').put(item);
  const version = { id: item.id, updatedAt: item.updatedAt };
  if (before) return saveEdit(tx, item, before);
  indexSavedLink(tx, item);
  // 新規作成と完全削除には以前のメモを引き継がない。
  tx.objectStore('pending').put(version);
}

async function saveEdit(tx: IDBTransaction, item: Favorite, before: MemoBase) {
  if (before.memo !== (item.memo ?? '')) await rememberMemo(tx, item, before);
  await queueEdit(tx, { id: item.id, updatedAt: item.updatedAt, memoBase: before });
}

// 設定の同期待ち表示には、本文・画像・IDを開かず削除の送信待ちも含める。
export async function countPending(): Promise<number> {
  const tx = (await db()).transaction('pending');
  return request(tx.objectStore('pending').count());
}

// 比較用メモを含む行を小分けに読み、分類と件数のみを渡す。診断では内訳が確定した時点で止める。
async function classifyPending(stopWhenMixed: boolean) {
  const counts = { changes: 0, rechecks: 0 };
  const store = (await db()).transaction('pending').objectStore('pending');
  let start: IDBKeyRange | undefined;
  for (;;) {
    const rows = await request<PendingChange[]>(store.getAll(start, 128));
    for (const row of rows) counts[recheckOnly(row) ? 'rechecks' : 'changes']++;
    if (stopWhenMixed && counts.changes && counts.rechecks) return counts;
    if (rows.length < 128) return counts;
    start = IDBKeyRange.lowerBound(rows[rows.length - 1].id, true);
  }
}

export const pendingCounts = () => classifyPending(false);

export type PendingKind = 'none' | 'recheck' | 'changes' | 'mixed';

export async function pendingKind(): Promise<PendingKind> {
  const { changes, rechecks } = await classifyPending(true);
  if (changes) return rechecks ? 'mixed' : 'changes';
  return rechecks ? 'recheck' : 'none';
}

// バックアップ状況ではゴミ箱を除き、現在の一覧にあるIDだけを照合する。画像は読み直さない。
export async function pendingIds() {
  const store = (await db()).transaction('pending').objectStore('pending');
  return new Set(await request(store.getAllKeys()));
}

export async function listPending(): Promise<Favorite[]> {
  const tx = (await db()).transaction(['pending', 'posts']);
  const keys = await request(tx.objectStore('pending').getAllKeys());

  return (
    await Promise.all(keys.map((k) => request<Favorite | undefined>(tx.objectStore('posts').get(k))))
  ).filter((v): v is Favorite => !!v);
}

// 初回は1件ずつの照会を避けて同期待ちをまとめて読む。少数の編集だけなら該当IDに限定する。
async function forPending(
  pending: IDBObjectStore,
  records: readonly Favorite[],
  visit: (edit: PendingChange, post: Favorite) => void,
) {
  const selected = new Map(records.map((post) => [post.id, post]));
  if (selected.size < 128 || selected.size * 4 < (await request(pending.count()))) {
    const ids = [...selected.keys()];
    for (let i = 0; i < ids.length; i += 128) {
      const rows = await Promise.all(
        ids.slice(i, i + 128).map((id) => request<PendingChange | undefined>(pending.get(id))),
      );
      for (const row of rows) if (row) visit(row, selected.get(row.id)!);
    }
    return;
  }

  let start: IDBKeyRange | undefined;
  for (;;) {
    const rows = await request<PendingChange[]>(pending.getAll(start, 256));
    for (const row of rows) {
      const post = selected.get(row.id);
      if (post) visit(row, post);
    }
    if (rows.length < 256) return;
    start = IDBKeyRange.lowerBound(rows[rows.length - 1].id, true);
  }
}

// 送信に成功しても、その応答を受け取る前に通信が切れることがある。
// 先に送信するメモを控え、復旧後の読み取りで自分の送信分を識別できるようにする。
export async function rememberOutgoingMemos(posts: readonly Favorite[]): Promise<void> {
  const tx = (await db()).transaction('pending', 'readwrite');
  const pending = tx.objectStore('pending');
  await commitWrites(tx, () =>
    forPending(pending, posts, (edit, post) => {
      if (post.deletedAt || post.trashedAt || !edit.memoBase || edit.updatedAt < post.updatedAt) return;
      pending.put({ ...edit, unverifiedMemo: memoBase(post) });
    }),
  );
}

export async function markSynced(id: string, updatedAt: string): Promise<void> {
  const tx = (await db()).transaction('pending', 'readwrite');
  await commitWrites(tx, async () => {
    const store = tx.objectStore('pending');
    const pending = await request<PendingChange | undefined>(store.get(id));

    if (pending?.updatedAt === updatedAt) {
      store.delete(id);
    } else if (pending?.unverifiedMemo?.updatedAt === updatedAt) {
      // 直接確認できた送信分まで比較元を進め、送信中の再編集は次回の同期に残す。
      store.put({ id, updatedAt: pending.updatedAt, memoBase: pending.unverifiedMemo });
    }
  });
}

// 保存先から直接読み直したカードと、端末の現在の版を同時に照合する。
// 同じ時刻のまま内容が変わっていても、未送信の変更を消さない。
export async function markBatchSynced(records: readonly Favorite[]): Promise<void> {
  if (!records.length) return;
  const tx = (await db()).transaction(['pending', 'posts'], 'readwrite');
  const pending = tx.objectStore('pending');
  const posts = tx.objectStore('posts');
  await commitWrites(tx, async () => {
    const total = await request(pending.count());
    if (!total) return;
    const expected = new Map<string, Favorite>();
    await forPending(pending, records, (edit, post) => {
      if (edit.updatedAt === post.updatedAt) {
        expected.set(post.id, post);
      } else if (
        edit.updatedAt > post.updatedAt &&
        edit.unverifiedMemo?.updatedAt === post.updatedAt &&
        JSON.stringify(edit.unverifiedMemo) === JSON.stringify(memoBase(post))
      ) {
        // 送信中の再編集は残し、確認できたメモまで比較元を進める。
        pending.put({ id: post.id, updatedAt: edit.updatedAt, memoBase: edit.unverifiedMemo });
      }
    });
    if (!expected.size) return;

    const confirmed: string[] = [];
    const check = (local: Favorite) => {
      const remote = expected.get(local.id);
      if (remote && JSON.stringify(normalizePost(local)) === JSON.stringify(normalizePost(remote)))
        confirmed.push(local.id);
    };
    if (expected.size >= 128 && expected.size * 4 >= (await request(posts.count()))) {
      await scanRecords(posts, check);
    } else {
      const ids = [...expected.keys()];
      for (let i = 0; i < ids.length; i += 32) {
        const batch = await Promise.all(
          ids.slice(i, i + 32).map((id) => request<Favorite | undefined>(posts.get(id))),
        );
        for (const post of batch) if (post) check(post);
      }
    }
    if (confirmed.length === total) pending.clear();
    else for (const id of confirmed) pending.delete(id);
  });
}

export async function markAllPending(): Promise<void> {
  const tx = (await db()).transaction(['posts', 'pending'], 'readwrite');
  const pending = tx.objectStore('pending');

  await commitWrites(tx, async () => {
    // 再接続で全件を照合するときも、まだ送れていない編集の比較元を消さない。
    const existing = new Set(await request(pending.getAllKeys()));
    await scanRecords(tx.objectStore('posts'), ({ id, updatedAt }) => {
      if (!existing.has(id)) pending.put({ id, updatedAt, recheck: true });
    });
  });
}

// 全件照合用の行とカードを同じ時点で読む。前回の転送結果が未確認の行は対象外。
export async function readRecheck(id: string) {
  const tx = (await db()).transaction(['pending', 'posts']);
  const row = await request<PendingChange | undefined>(tx.objectStore('pending').get(id));
  if (!row || !recheckOnly(row)) return;
  const post = await request<Favorite | undefined>(tx.objectStore('posts').get(id));
  if (post && !post.deletedAt && !post.trashedAt && post.updatedAt === row.updatedAt) return post;
}

// 大きな一覧ではカードと送信状態を同一時点でまとめて読む。
// 編集前のメモや画像が入るため、送信待ちの値を一度に全件は保持しない。
export async function batchRechecks(ids: ReadonlyMap<string, unknown>) {
  const tx = (await db()).transaction(['pending', 'posts']);
  const pending = tx.objectStore('pending');
  const blocked = new Map<string, string | null>();
  let start: IDBKeyRange | undefined;
  for (;;) {
    const rows = await request<PendingChange[]>(pending.getAll(start, 256));
    for (const row of rows) {
      if (ids.has(row.id)) blocked.set(row.id, recheckOnly(row) ? row.updatedAt : null);
    }
    if (rows.length < 256) break;
    start = IDBKeyRange.lowerBound(rows[rows.length - 1].id, true);
  }
  const posts: Favorite[] = [];
  await scanRecords(tx.objectStore('posts'), (post) => {
    if (!ids.has(post.id) || post.deletedAt || post.trashedAt) return;
    if (blocked.has(post.id) && blocked.get(post.id) !== post.updatedAt) return;
    posts.push(post);
  });
  return posts;
}

// 照合の途中で編集されていれば、たとえ同時刻でもその変更は通常の送信対象に残す。
export async function finishRechecks(confirmed: ReadonlyMap<string, string>) {
  if (!confirmed.size) return;
  const tx = (await db()).transaction('pending', 'readwrite');
  const store = tx.objectStore('pending');
  await commitWrites(tx, async () => {
    await Promise.all(
      Array.from(confirmed, async ([id, updatedAt]) => {
        const row = await request<PendingChange | undefined>(store.get(id));
        if (row && recheckOnly(row) && row.updatedAt === updatedAt) store.delete(id);
      }),
    );
  });
}

export const CARD_VERSIONS_KEY = 'truefav:card-versions-v1';
export const LAST_SYNC_KEY = 'truefav:last-sync';

// 本文を転送している間も、別のタブや拡張の右クリックからカードを編集できる。
// 送信待ちの確認と完了日時の記録を同じトランザクションにし、途中の編集を取りこぼさない。
export async function commitSyncResult(
  completedAt: string,
  conflicts: ReadonlyMap<string, PendingMemoConflict>,
  articleStamp: string | undefined,
  summary?: SyncSummary,
): Promise<boolean> {
  const tx = (await db()).transaction(['pending', 'meta'], 'readwrite');
  const pending = tx.objectStore('pending');
  let ready = false;
  await commitWrites(tx, async () => {
    if ((await request(pending.count())) !== conflicts.size) return;
    if ((await request(tx.objectStore('meta').get(articleChangeKey))) !== articleStamp) return;
    if (conflicts.size) {
      // 表示予定の競合だけが残る場合は再送せず、前回の完了日時を維持する。
      const edits = await request<PendingChange[]>(pending.getAll());
      ready = edits.every(({ id, updatedAt }) => conflicts.get(id)?.localUpdatedAt === updatedAt);
      return;
    }
    tx.objectStore('meta').put(completedAt, LAST_SYNC_KEY);
    if (summary) tx.objectStore('meta').put(summary, SYNC_SUMMARY_KEY);
    ready = true;
  });
  return ready;
}
