import { bookmarkId } from './bookmark';
import { noteUrl } from './note-url';
import type { Bookmark } from './types';
import { normalizeNoteFields, normalizeTags } from './validation';

export { isNoteUrl } from './note-url';
// 新規はタイトル省略で無題。編集時は省略で元の題名を保ち、空文字で明示的に外す。
export type NoteInput = { title?: string; memo: string; tags?: string[] };

// 取り込み元の識別子や日誌の日付が同じなら、別の端末でも同じメモにする。
// 通常のメモと同じ形式の内部キーを作る。名前空間と版は呼び出し側で付ける。
export async function stableNoteUrl(identity: string) {
  const hex = (await bookmarkId(identity)).slice(4);
  return noteUrl(
    [
      hex.slice(0, 8),
      hex.slice(8, 12),
      '4' + hex.slice(13, 16),
      '8' + hex.slice(17, 20),
      hex.slice(20, 32),
    ].join('-'),
  );
}

// 本文を変更しても同じカードとして更新でき、同文のメモも別々に保存できる。
export async function createNote(input: NoteInput): Promise<Bookmark> {
  const fields = normalizeNoteFields(input);
  const tags = normalizeTags(input.tags ?? []);
  const url = noteUrl(crypto.randomUUID());
  const id = await bookmarkId(url);
  const now = new Date().toISOString();
  return { kind: 'bookmark', id, url, ...fields, tags, savedAt: now, updatedAt: now };
}
