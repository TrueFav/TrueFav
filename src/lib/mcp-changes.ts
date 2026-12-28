// AIからの依頼、承認時の変更、取り消し用の差分は常に同じ取引で扱う。
import { artworkSharingId, artworkGranted } from './phixiv';
import { createBookmark } from './bookmark';
import { commitWrites, request } from './indexed-db';
import { nextDate } from './library-record';
import type { ExportRecord } from './mcp-export';
import type { RemotePublisher } from './mcp-remote';
import { automaticOperation, changeOperation, type Delivery } from './mcp-auto';
import { recordOutcome } from './mcp-results';
import { sharingExpiresAt } from './mcp-duration';
import {
  canAddMcpTag,
  matchesMcpTag,
  matchesRemoteCard,
  memoFitsChecklist,
  memoFitsIndex,
} from './mcp-scope';
import { parseMcpRequest, parseRemoteRequest, type McpRequest, type WriteOp } from './mcp-request';
import { setChecklistLines } from './mcp-checklist';
import { createNote } from './note';
import { bindMemoLinks } from './note-link-store';
import { libraryDatabase as db } from './profile-context';
import { dropRecentCards } from './recent-cards';
import { clearReadingPosition } from './reading-position';
import { getMeta, notify } from './repository-state';
import { otherSavedLink, prepareSavedLink } from './saved-link-index';
import { memoBase } from './sync-merge';
import { saveLocalChange } from './sync-queue';
import type { Favorite } from './types';
import { normalizeTags } from './validation';

// AIの依頼を識別する番号と取消に必要な差分は、この端末内にだけ残す。
const historyKey = 'truefav-mcp-history';
export interface McpChange {
  op: WriteOp;
  checklist?: true;
  id: string;
  requestId: string;
  applied: string;
  revision: string;
  before?: string;
  tags?: string[];
  memo?: string;
  noteLinks?: Favorite['noteLinks'];
  length?: number;
}
export async function mcpHistory() {
  return (await getMeta<McpChange[]>(historyKey)) ?? [];
}

// ゴミ箱から完全に削除するときは、取り消し用に控えた変更前の本文やタグも残さない。
export async function dropMcpHistory(tx: IDBTransaction, removed: ReadonlySet<string>) {
  if (!removed.size) return;
  const meta = tx.objectStore('meta');
  const history = await request<McpChange[] | undefined>(meta.get(historyKey));
  if (!history?.length) return;
  const keep = history.filter((row) => !removed.has(row.id));
  if (keep.length !== history.length) meta.put(keep, historyKey);
}

// 呼び出し元は共有設定のロックを保持。別タブの処理済み記録とカードの版も同じ取引で再確認する。
export async function commitMcpRequest(
  key: string,
  input: McpRequest,
  decision: 'approve' | 'auto' | 'dismiss',
  source: 'local' | 'remote' = 'local',
  shareTag?: string,
  delivery?: Delivery,
) {
  const change = source === 'remote' ? parseRemoteRequest(input) : parseMcpRequest(input);
  const made =
    decision === 'dismiss'
      ? undefined
      : change.op === 'note'
        ? await createNote({ title: change.title, memo: change.memo, tags: change.tags })
        : change.op === 'bookmark'
          ? await createBookmark({
              url: change.url,
              title: change.title ?? '',
              text: '',
              memo: change.memo,
              tags: change.tags,
            })
          : undefined;
  const link = made && change.op === 'bookmark' ? await prepareSavedLink(made.url) : undefined;
  const tx = (await db()).transaction(['posts', 'meta', 'pending'], 'readwrite');
  const store = tx.objectStore('posts');
  const meta = tx.objectStore('meta');
  const reply: { result: 'applied' | 'conflict' | 'dismissed' | 'done' } = { result: 'conflict' };

  await commitWrites(tx, async () => {
    // クラウドとローカルは同時に使える。表示元の受信箱の許可と処理済み番号だけを見る。
    if (shareTag !== undefined && (decision !== 'approve' || !made)) return;
    const sourceKey = source === 'remote' ? 'truefav-mcp-remote' : 'truefav-mcp-export';
    const entry = await request<ExportRecord | RemotePublisher | undefined>(meta.get(sourceKey));
    const inbox = entry?.inbox;
    if (
      !entry ||
      !inbox ||
      inbox.key !== key ||
      entry.state.unverified ||
      entry.state.paused ||
      entry.state.problem ||
      (source === 'remote' && sharingExpiresAt(entry.state) <= Date.now())
    )
      return;
    if (inbox.done.includes(change.requestId)) {
      reply.result = 'done';
      return;
    }
    const record = () => {
      inbox.done.push(change.requestId);
      if (source === 'remote')
        recordOutcome(
          (entry as RemotePublisher).inbox,
          change,
          decision === 'dismiss' ? 'dismissed' : 'applied',
        );
      meta.put(entry, sourceKey);
    };
    if (decision === 'dismiss') {
      record();
      reply.result = 'dismissed';
      return;
    }
    // 限定許可での変更は、発行元・元の本文・開始時刻を照合できる自動受信だけを通す。
    // 手動確認やPCの受信ファイル経由で置き換え権限を代用させない。
    const automatic = source === 'remote' && decision === 'auto';
    if (!automatic && !inbox.allowed.includes(change.op)) return;
    if (source === 'local' && decision === 'auto' && (!inbox.automatic || change.op === 'replace')) return;
    const id = 'id' in change ? change.id : made!.id;
    const current = await request<Favorite | undefined>(store.get(id));
    const op = automatic
      ? automaticOperation(entry as RemotePublisher, change, current?.memo, delivery)
      : changeOperation(change, current?.memo);
    if (!op) return;
    const history = (await request<McpChange[] | undefined>(meta.get(historyKey))) ?? [];
    if (history.some((row) => row.requestId === change.requestId)) return delivery?.onHold?.('duplicate');
    const revision = nextDate(current?.updatedAt);
    const log: McpChange = {
      id,
      op: change.op,
      ...(op === 'check' && { checklist: true }),
      requestId: change.requestId,
      revision,
      applied: new Date().toISOString(),
    };
    if ('id' in change) {
      // 元の共有タグを外した、ゴミ箱に入れた、利用者が書き直した、といった変更を必ず優先する。
      const scope = entry.state;
      if (!current || current.updatedAt !== change.base) return delivery?.onHold?.('conflict');
      if (
        !(source === 'remote'
          ? matchesRemoteCard(current, scope)
          : matchesMcpTag(current, scope.tag, scope.files, scope.memos))
      )
        return delivery?.onHold?.('scope');
      const next = { ...current, updatedAt: revision };
      log.before = current.updatedAt;
      if (change.op === 'tags') {
        log.tags = current.tags;
        const tags = [...new Set([...current.tags, ...change.tags])];
        if (tags.length > 32) return delivery?.onHold?.('limit');
        next.tags = normalizeTags(tags);
      } else if (change.op === 'append') {
        log.length = current.memo?.length ?? 0;
        const memo = current.memo ? current.memo + '\n\n' + change.memo : change.memo;
        if (memo.length > 100000) return delivery?.onHold?.('limit');
        next.memo = memo;
      } else {
        if (!scope.memos || (decision !== 'approve' && source !== 'remote')) return;
        if (artworkSharingId(current) && !artworkGranted(current, scope)) return delivery?.onHold?.('scope');
        if ('lines' in change) {
          // 差分だけの依頼は、手動承認でも版の照合を省けない。本文を直接受け取らない。
          if (
            !automatic ||
            !('split' in scope) ||
            !scope.split ||
            !scope.longChecklist ||
            !memoFitsChecklist(current, scope)
          )
            return delivery?.onHold?.('scope');
          const memo = setChecklistLines(current.memo ?? '', change.lines, change.checked);
          if (memo === undefined) return delivery?.onHold?.('conflict');
          if (memo === current.memo) return delivery?.onHold?.('duplicate');
          next.memo = memo;
        } else {
          // 本文全体を差し替える従来の形式は、検索索引が抜粋なら引き続き拒否する。
          if (source === 'remote' && !memoFitsIndex(current, scope)) return delivery?.onHold?.('scope');
          next.memo = change.memo;
        }
        log.memo = current.memo;
      }
      if (change.op !== 'tags' && current.noteLinks) log.noteLinks = current.noteLinks;
      if (next.memo !== current.memo) await bindMemoLinks(tx, next);
      await saveLocalChange(tx, next, memoBase(current));
    } else {
      // 新規作成で既存のURLや削除記録を上書きしない。
      if (!made || current || (link && (await otherSavedLink(tx, id, link))))
        return delivery?.onHold?.('duplicate');
      if (shareTag !== undefined) {
        // 画面を開いた後に共有範囲が変わった場合、別のタグに読み替えず再確認を求める。
        if (!canAddMcpTag(made, entry.state, shareTag)) return;
        made.tags.push(shareTag);
      }
      made.updatedAt = revision;
      await bindMemoLinks(tx, made);
      await saveLocalChange(tx, made);
    }
    record();
    meta.put([log, ...history].slice(0, 100), historyKey);
    reply.result = 'applied';
  });
  if (reply.result === 'applied') notify();
  return reply.result;
}

// 直前までAIが変更した版だけを新しい順に戻す。作成の取消は通常のゴミ箱へ移す。
export async function undoMcpChanges(ids: string[]) {
  const selected = new Set(ids);
  const tx = (await db()).transaction(['posts', 'meta', 'pending'], 'readwrite');
  const meta = tx.objectStore('meta');
  const store = tx.objectStore('posts');
  let count = 0;
  await commitWrites(tx, async () => {
    const history = (await request<McpChange[] | undefined>(meta.get(historyKey))) ?? [];
    const keep: McpChange[] = [];
    const hidden = new Set<string>();
    for (const edit of history) {
      if (!selected.has(edit.requestId)) {
        keep.push(edit);
        continue;
      }
      const post = await request<Favorite | undefined>(store.get(edit.id));
      if (!post || post.deletedAt || post.trashedAt || post.updatedAt !== edit.revision) {
        keep.push(edit);
        continue;
      }
      const next = { ...post, updatedAt: nextDate(post.updatedAt) };
      if (edit.op === 'tags') next.tags = edit.tags!;
      else if (edit.op === 'append' || edit.op === 'replace') {
        const restored = edit.op === 'append' ? post.memo?.slice(0, edit.length) : edit.memo;
        if (restored) next.memo = restored;
        else delete next.memo;
        if (edit.noteLinks) next.noteLinks = edit.noteLinks;
        else delete next.noteLinks;
      } else {
        next.trashedAt = new Date().toISOString();
        hidden.add(next.id);
      }
      await saveLocalChange(tx, next, memoBase(post));
      const previous = history.find((row) => row.id === post.id && row.revision === edit.before);
      if (previous) previous.revision = next.updatedAt;
      count++;
    }
    for (const id of hidden) clearReadingPosition(meta, id);
    await dropRecentCards(meta, hidden);
    meta.put(keep, historyKey);
  });
  if (count) notify();
  return count;
}
