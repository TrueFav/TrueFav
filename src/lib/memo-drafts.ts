import { type Attachments, normalizeAttachments } from './attachments';
import { commitWrites, request } from './indexed-db';
import { uiText } from './i18n';
import { libraryDatabase } from './profile-context';
import type { Annotations, Favorite, NoteLink } from './types';
import { UserError } from './user-error';

export type DraftTarget = 'new-note' | 'new-link' | `card:${string}`;
export type MemoDraft = {
  revision: string;
  memo: string;
  title?: string;
  site?: string;
  // 同じURLの再登録と、ほかの画面からの変更を分けて判定する。
  savedAt?: string;
  version?: string;
  noteLinks?: NoteLink[];
  attachments?: Attachments;
  // 直接入力したURLを退避する画面だけが指定。WebのURL追加ではホスト名だけを残す。
  url?: string;
  tags?: string;
  selectedTags?: string[];
  source?: Pick<Annotations, 'authorOverride' | 'text'>;
};

export type DraftFields = Omit<MemoDraft, 'revision' | 'savedAt' | 'version'>;

export function draftTarget(source: 'note' | 'link' | Pick<Favorite, 'id'>): DraftTarget {
  return typeof source === 'string' ? `new-${source}` : `card:${source.id}`;
}

// textarea の改行は LF になる。本文を編集していないときは取り込み時の改行を維持する。
export function editorMemo(value: string, original = '') {
  return value === original || value === original.replace(/\r\n?/g, '\n') ? original : value;
}

// 添付の空配列は画像をすべて外した編集。本文が同じでも、履歴から戻したリンクは残す。
// 各画面が実際に退避する項目だけで判定する。Webの新規リンクではURL本体を渡さない。
export function draftChanged(initial: DraftFields, next: DraftFields, isNew: boolean) {
  if (next.attachments || next.noteLinks?.length) return true;
  if (next.source && Object.keys(next.source).length) return true;
  if (next.selectedTags && JSON.stringify(next.selectedTags) !== JSON.stringify(initial.selectedTags ?? []))
    return true;
  if (next.tags !== undefined && next.tags !== (initial.tags ?? '')) return true;
  if (next.url !== undefined && next.url !== (initial.url ?? '')) return true;
  if (isNew && !next.memo.trim() && !next.title?.trim()) return false;
  return (
    editorMemo(next.memo, initial.memo) !== initial.memo ||
    (next.title !== undefined && next.title !== (initial.title ?? ''))
  );
}

const prefix = 'memo-draft:';
const imagesKey = (target: DraftTarget) => 'memo-draft-images:' + target;
export const draftKey = (target: DraftTarget) => prefix + target;
export const draftLimit = 20;
export const draftLifetime = 30 * 86400000;
export class DraftFullError extends Error {}

// 本文を書くたびに画像を読み書きしない。画像だけを削除した変更は空配列で残す。
type Stored = Omit<MemoDraft, 'attachments'> & { expires?: number; media?: string };

export function deleteDraft(store: IDBObjectStore, target: DraftTarget) {
  store.delete(draftKey(target));
  store.delete(imagesKey(target));
}

// 画像を開かず、本文は一覧で使う冒頭だけ返す。以前の版の期限がない下書きも引き継ぐ。
export async function draftSummaries(store: IDBObjectStore, pruneExpired = false) {
  const range = IDBKeyRange.bound(prefix, prefix + '\uffff');
  const keys = await request<IDBValidKey[]>(store.getAllKeys(range));
  const rows = [];
  const now = Date.now();
  for (const key of keys) {
    const draft = await request<Stored>(store.get(key));
    const target = String(key).slice(prefix.length) as DraftTarget;
    if (draft.expires !== undefined && draft.expires <= now) {
      if (pruneExpired) deleteDraft(store, target);
      continue;
    }
    rows.push({
      target,
      revision: draft.revision,
      expires: draft.expires,
      savedAt: draft.savedAt,
      title: (draft.title || draft.site || '').slice(0, 128),
      excerpt: draft.memo.slice(0, 160),
    });
  }
  return rows.sort((a, b) => (b.expires ?? 0) - (a.expires ?? 0));
}

export async function listDrafts() {
  return draftSummaries((await libraryDatabase()).transaction('meta').objectStore('meta'));
}

async function prune(store: IDBObjectStore) {
  return (await draftSummaries(store, true)).length;
}

export async function readMemoDraft(target: DraftTarget): Promise<MemoDraft | undefined> {
  const db = await libraryDatabase();
  const store = db.transaction('meta').objectStore('meta');
  const row = await request<Stored | undefined>(store.get(draftKey(target)));
  if (!row) return;
  const { expires, media, ...draft } = row;
  if (expires !== undefined && expires <= Date.now()) {
    const tx = db.transaction('meta', 'readwrite');
    await commitWrites(tx, async () => {
      await prune(tx.objectStore('meta'));
    });
    return;
  }
  if (media) {
    const entry = await request<Attachments | undefined>(store.get(imagesKey(target)));
    if (!entry) throw Error('Missing draft images');
    return { ...draft, attachments: normalizeAttachments(entry) ?? { images: [] } };
  }
  return draft;
}

// 暗号化プロファイルでは commitWrites が保護された領域の書き込み完了まで待つ。
export async function changeMemoDraft(
  target: DraftTarget,
  expected?: string,
  next?: MemoDraft,
  keepImages = false,
) {
  const key = draftKey(target);
  const tx = (await libraryDatabase()).transaction(['meta', 'posts'], 'readwrite');
  await commitWrites(tx, async () => {
    const store = tx.objectStore('meta');
    const current = await request<Stored | undefined>(store.get(key));
    if (current?.revision !== expected) throw Error('Draft changed');
    if (!next) return deleteDraft(store, target);
    if (target.startsWith('card:')) {
      const item = await request<Favorite | undefined>(tx.objectStore('posts').get(target.slice(5)));
      if (
        !item ||
        item.deletedAt ||
        item.trashedAt ||
        item.purged ||
        (next.savedAt && item.savedAt !== next.savedAt)
      )
        throw Error('Card unavailable');
    }
    if (!current && (await prune(store)) >= draftLimit) throw new DraftFullError();
    const { attachments, ...fields } = next;
    // 本文・入力欄は合計1 MiBまで。画像は通常の添付と同じ上限を別に検査する。
    if (new TextEncoder().encode(JSON.stringify(fields)).length > 1024 * 1024) throw Error('Large draft');
    let media = current?.media;
    if (!keepImages) {
      if (attachments) {
        store.put(normalizeAttachments(attachments) ?? { images: [] }, imagesKey(target));
        media = next.revision;
      } else if (media) {
        store.delete(imagesKey(target));
        media = undefined;
      }
    }
    store.put({ ...fields, expires: Date.now() + draftLifetime, ...(media && { media }) }, key);
  });
}

// 入力中に複数回更新されても直前の書き込みが終わってから最新の一件を処理する。
// 保存や破棄後に、遅れて完了した編集から下書きを作り直さない。
export function draftWriter(target: DraftTarget, previous?: MemoDraft) {
  let revision = previous?.revision;
  let images = previous?.attachments;
  let queue = Promise.resolve();
  let finished = false;
  let generation = 0;
  function write(next: Omit<MemoDraft, 'revision'> | undefined) {
    const turn = ++generation;
    const job = queue.then(async () => {
      if (finished || turn !== generation) return;
      if (!next && !revision) return true;
      const draft = next && { ...next, revision: crypto.randomUUID() };
      await changeMemoDraft(target, revision, draft, images === draft?.attachments);
      revision = draft?.revision;
      images = draft?.attachments;
      return turn === generation;
    });
    queue = job.then(
      () => {},
      () => {},
    );
    return job;
  }
  async function finish() {
    finished = true;
    await queue;
    if (revision) await changeMemoDraft(target, revision);
    revision = undefined;
  }
  return { write, finish };
}

// 開いた時点のカードの世代と版を固定する。同じURLを再登録した別のカードの
// 下書きは表示も削除もしない。保存先はこの一覧内の「下書きの管理」で確認できる。
export async function openEditorDraft(mode: 'note' | 'link', card?: Favorite) {
  const target = draftTarget(card ?? mode);
  const savedAt = card?.savedAt;
  const version = card?.updatedAt;
  const draft = await readMemoDraft(target);
  if (draft?.savedAt && draft.savedAt !== savedAt) {
    throw new UserError(
      uiText(
        '確認中に記録が変更されました。開き直してください。',
        'The item changed during review. Reopen it to try again.',
      ),
    );
  }

  const changed = !!draft && (draft.version ?? '') !== (version ?? '');
  const writer = draftWriter(target, draft);
  return {
    draft,
    changed,
    // モバイルで競合を別のメモとして開いた場合、再開時にも元カードと区別する。
    write(fields: DraftFields | undefined, base = version) {
      return writer.write(fields && { ...fields, savedAt, version: base });
    },
    finish: writer.finish,
  };
}
