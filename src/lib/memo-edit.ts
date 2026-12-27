import { saveNote, updateCardDetails } from './client';
import { editorMemo } from './memo-drafts';
import type { MemoRevision } from './memo-revisions';
import { isNoteUrl } from './note-url';
import type { Bookmark, Favorite } from './types';

type MemoEdit = Parameters<typeof updateCardDetails>[1] & { memo: string; tags: string[] };

// 新規メモ・独立メモの変更・既存カードへの書き込みは、どの画面でも同じ版照合を通す。
// URLの新規登録は共有経由の重複確認や受領記録が必要なため、ここでは扱わない。
export async function saveMemoEdit(
  current: Favorite | undefined,
  input: MemoEdit,
  revision?: MemoRevision,
): Promise<{ id: string; created?: Bookmark }> {
  const fields = { ...input, memo: editorMemo(input.memo, current?.memo) };
  if (!current || (current.kind === 'bookmark' && isNoteUrl(current.url))) {
    const note = await saveNote(fields, current, revision);
    return current ? { id: note.id } : { id: note.id, created: note };
  }
  await updateCardDetails(current, fields, revision);
  return { id: current.id };
}
