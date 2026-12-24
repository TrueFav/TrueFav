import { markdownLinks } from './markdown-links';
import { noteReferences } from './note-bindings';
import { isNoteUrl } from './note-url';
import type { Favorite } from './types';

export interface NoteRelation {
  source: Favorite;
  destination?: Favorite;
  reference?: string;
  missing?: 'unknown' | 'ambiguous' | 'unavailable';
}

// 参照の解釈はプレビューと同じ。開いている一覧の中だけで調べ、リンク先に通信しない。
// 表示名や見出しの違いで、同じメモ同士の関係を重複して数えない。
export function noteDirectory(posts: readonly Favorite[]) {
  const resolve = markdownLinks(posts);
  const linked: NoteRelation[] = [];
  const missing: NoteRelation[] = [];
  const incoming = new Set<string>();
  const outgoing = new Set<string>();
  const notes: NoteRelation[] = [];
  for (const source of posts) {
    if (source.deletedAt || source.trashedAt) continue;
    if (isNoteUrl(source.url)) notes.push({ source });
    if (!source.memo?.includes('[')) continue;
    const seen = new Set<string>([source.id]);
    for (const { target, kind } of noteReferences(source.memo, { includeCards: true }).values()) {
      if (target.startsWith('#')) continue;
      const { note, saved, ambiguous, card } = resolve.details(source, target, kind);
      if (!note) {
        missing.push({
          source,
          reference: target,
          missing: ambiguous ? 'ambiguous' : saved || card ? 'unavailable' : 'unknown',
        });
      } else if (!seen.has(note.id)) {
        seen.add(note.id);
        outgoing.add(source.id);
        incoming.add(note.id);
        linked.push({ source, destination: note, reference: target });
      }
    }
  }
  return {
    linked,
    missing,
    noOutgoing: notes.filter(({ source }) => !outgoing.has(source.id)),
    noIncoming: notes.filter(({ source }) => !incoming.has(source.id)),
  };
}
