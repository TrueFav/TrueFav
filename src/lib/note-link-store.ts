import { libraryRow } from './attachment-summary';
import { request } from './indexed-db';
import { nextDate } from './library-record';
import { markdownLinks } from './markdown-links';
import { bindReferences, noteReferences, type NoteTarget } from './note-bindings';
import { isNoteUrl } from './note-url';
import { scanRecords } from './record-scan';
import { memoBase } from './sync-merge';
import { saveLocalChange } from './sync-queue';
import type { Bookmark, Favorite } from './types';

// 大きな添付画像や本文を索引に持ち越さない。現在のプロファイルだけを同じ取引で照合する。
async function noteTargets(store: IDBObjectStore, visit?: (post: Favorite) => void) {
  const notes: NoteTarget[] = [];
  await scanRecords(store, (post) => {
    if (post.deletedAt || post.trashedAt) return;
    if (post.kind === 'bookmark' && isNoteUrl(post.url)) {
      const { id, url, title, notePath, noteAliases } = post;
      notes.push({ id, url, title, notePath, noteAliases });
    }
    visit?.(post);
  });
  return markdownLinks(notes);
}

// 既存リンクの表示名だけを直したときや、参照のない通常の保存では全件を読まない。
export async function bindMemoLinks(tx: IDBTransaction, post: Favorite) {
  const refs = noteReferences(post.memo);
  let links = bindReferences(post, refs);
  if (links.length < refs.size) {
    const resolve = await noteTargets(tx.objectStore('posts'));
    links = bindReferences(post, refs, resolve);
  }
  if (links.length) post.noteLinks = links;
  else delete post.noteLinks;
}

// 旧版やインポート由来の参照はIDがない。改題する直前の名前で一意に決まるものだけ補う。
// 改題と参照元の変更を一括で確定し、本文そのものや無関係なカードの更新日時には触れない。
export async function bindBeforeRename(tx: IDBTransaction, old: Bookmark, saved: Bookmark) {
  const edits = new Map<string, { previous: string | null; item: Favorite }>();
  const store = tx.objectStore('posts');
  const candidates: string[] = [];
  const possible = markdownLinks([old]);
  const resolve = await noteTargets(store, (post) => {
    if (post.id === old.id || !post.memo?.includes('[')) return;
    const refs = noteReferences(post.memo);
    if (bindReferences(post, refs, possible).length > (post.noteLinks?.length ?? 0)) candidates.push(post.id);
  });

  for (const id of candidates) {
    const source = await request<Favorite>(store.get(id));
    const links = bindReferences(source, noteReferences(source.memo), resolve, old.id);
    if (links.length <= (source.noteLinks?.length ?? 0)) continue;
    const updated = { ...source, noteLinks: links, updatedAt: nextDate(source.updatedAt) };
    await saveLocalChange(tx, updated, memoBase(source));
    edits.set(id, { previous: source.updatedAt, item: libraryRow(updated) });
  }

  const links = bindReferences(saved, noteReferences(saved.memo), resolve);
  if (links.length) saved.noteLinks = links;
  else delete saved.noteLinks;
  return edits;
}
