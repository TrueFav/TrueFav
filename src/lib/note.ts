import { bookmarkId } from './bookmark';
import { noteUrl } from './note-url';
import type { Bookmark } from './types';
import { normalizeNoteFields, normalizeTags } from './validation';

export { isNoteUrl } from './note-url';
export type NoteInput = { title?: string; memo: string; tags?: string[] };

// 本文を変更しても同じカードとして更新でき、同文のメモも別々に保存できる。
export async function createNote(input: NoteInput): Promise<Bookmark> {
  const fields = normalizeNoteFields(input);
  const tags = normalizeTags(input.tags ?? []);
  const url = noteUrl(crypto.randomUUID());
  const id = await bookmarkId(url);
  const now = new Date().toISOString();
  return { kind: 'bookmark', id, url, ...fields, tags, savedAt: now, updatedAt: now };
}
