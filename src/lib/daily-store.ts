import { libraryRow } from './attachment-summary';
import { bookmarkId } from './bookmark';
import { readDaily, sameDaily, validDay } from './daily-fields';
import { uiText } from './i18n';
import { commitWrites, request } from './indexed-db';
import { nextDate } from './library-record';
import { stableNoteUrl } from './note';
import { bindMemoLinks } from './note-link-store';
import { libraryDatabase } from './profile-context';
import { clearReadingPosition } from './reading-position';
import { notify } from './repository-state';
import { memoBase } from './sync-merge';
import { saveLocalChange } from './sync-queue';
import type { Bookmark, Favorite } from './types';
import { UserError } from './user-error';
import { normalizeNoteFields } from './validation';

export type DailyPatch = { later?: boolean; remind?: string | null; resume?: boolean };

function checkDay(day: string) {
  if (!validDay(day)) throw new UserError(uiText('日時が正しくありません。', 'Invalid date or time.'));
}

function changed() {
  return new UserError(
    uiText(
      '確認中に記録が変更されました。開き直してください。',
      'The item changed during review. Reopen it to try again.',
    ),
  );
}

function publish(saved: Favorite, previous: string | null) {
  notify(new Map([[saved.id, { previous, item: libraryRow(saved) }]]));
  return saved;
}

// 一覧では添付を遅延取得する。手元の表示用カードをそのまま書き戻さない。
export async function changeDaily(post: Favorite, patch: DailyPatch): Promise<Favorite> {
  if (patch.remind != null) checkDay(patch.remind);
  const tx = (await libraryDatabase()).transaction(['posts', 'pending', 'meta'], 'readwrite');
  const old = await request<Favorite | undefined>(tx.objectStore('posts').get(post.id));
  if (
    !old ||
    old.deletedAt ||
    old.trashedAt ||
    old.url !== post.url ||
    old.savedAt !== post.savedAt ||
    old.updatedAt !== post.updatedAt
  )
    throw changed();

  const updatedAt = nextDate(old.updatedAt);
  const fields = { ...old.daily };
  if (patch.later !== undefined) fields.later = patch.later ? true : undefined;
  if (patch.remind !== undefined) fields.remind = patch.remind ?? undefined;
  if (patch.resume !== undefined) fields.resume = patch.resume ? updatedAt : undefined;
  const daily = readDaily(fields, !!old.daily?.journal);
  if (sameDaily(old.daily, daily)) return old;
  const saved = { ...old, updatedAt };
  if (daily) saved.daily = daily;
  else delete saved.daily;
  await commitWrites(tx, () => {
    if (patch.resume !== undefined) clearReadingPosition(tx.objectStore('meta'), old.id);
    return saveLocalChange(tx, saved, memoBase(old));
  });
  return publish(saved, old.updatedAt);
}

// 対象日のメモを同じ書き込み取引の中で読み直す。複数タブからの同時追記を順に処理し、
// 改題やタグ、画像、リンクをそのまま残す。初回も別端末の同日分と競合を検出できるようにする。
export async function appendJournal(day: string, text: string): Promise<Favorite> {
  checkDay(day);
  const entry = normalizeNoteFields({ memo: text });
  const url = await stableNoteUrl('truefav:journal:1:' + day);
  const id = await bookmarkId(url);
  const tx = (await libraryDatabase()).transaction(['posts', 'pending', 'meta'], 'readwrite');
  const prior = await request<Favorite | undefined>(tx.objectStore('posts').get(id));
  const old = prior?.deletedAt ? undefined : prior;
  if (old?.trashedAt)
    throw new UserError(
      uiText(
        'この日のメモはゴミ箱にあります。復元してから追記してください。',
        'This daily note is in the trash. Restore it before appending.',
      ),
    );
  if (
    old &&
    (old.kind !== 'bookmark' || old.url !== url || (old.daily?.journal && old.daily.journal !== day))
  )
    throw changed();

  const updatedAt = nextDate(prior?.updatedAt);
  const saved: Bookmark = old
    ? {
        ...old,
        ...normalizeNoteFields({ title: old.title, memo: old.memo + '\n\n' + entry.memo }),
        updatedAt,
      }
    : { kind: 'bookmark', id, url, ...entry, tags: [], savedAt: updatedAt, updatedAt };
  saved.daily = { ...old?.daily, journal: day };
  const before = old ? memoBase(old) : { memo: '', updatedAt };
  await commitWrites(tx, async () => {
    await bindMemoLinks(tx, saved);
    await saveLocalChange(tx, saved, before);
  });
  return publish(saved, prior?.updatedAt ?? null);
}
