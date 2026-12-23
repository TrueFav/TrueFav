import { bookmarkId } from './bookmark';
import { uiText } from './i18n';
import type { Favorite } from './types';
import { UserError } from './user-error';
import { normalizePost } from './validation';

// 同期元・復元元にかかわらず、カードの識別と版の順序には同じ規則を使う。
// URL はカードの識別専用。ファイル名、パス、読み取り権限を埋め込まない。
export const localFileUrl = 'https://files.truefav.invalid/';

export async function validatedRecord(input: Favorite): Promise<Favorite> {
  const item = normalizePost(input);
  if (item.kind === 'bookmark' && !item.purged && item.id !== (await bookmarkId(item.url))) {
    throw new UserError(
      uiText('ブックマークの内容を確認できませんでした。', 'Couldn’t verify the bookmark.'),
    );
  }
  return item;
}

// 同じミリ秒の連続編集や端末間の時計のずれがあっても、必ず前の版より新しくする。
export const nextDate = (previous?: string) =>
  new Date(Math.max(Date.now(), previous ? Date.parse(previous) + 1 : 0)).toISOString();

// 同時刻なら削除を優先する。それでも同じなら、正規化した内容を比較して
// どの端末でも同じ版を採用する。remote は validatedRecord で正規化済み。
export function preferRemote(remote: Favorite, local?: Favorite): boolean {
  if (!local) return true;
  if (remote.updatedAt !== local.updatedAt) return remote.updatedAt > local.updatedAt;
  if (!!remote.deletedAt !== !!local.deletedAt) return !!remote.deletedAt;
  if (!!remote.trashedAt !== !!local.trashedAt) return !!remote.trashedAt;
  return JSON.stringify(remote) > JSON.stringify(normalizePost(local));
}

// 自動統合の時刻は受信時刻まで進めない。元の両方の版を区別できる
// 最小の差に留め、遅れて届く削除と同時刻になったら preferRemote で削除を優先する。
export function mergedDate(
  local: Favorite,
  remote: Pick<Favorite, 'updatedAt'>,
  mode: 'auto' | 'manual' = 'auto',
) {
  const latest = local.updatedAt > remote.updatedAt ? local.updatedAt : remote.updatedAt;
  return mode === 'manual' ? nextDate(latest) : new Date(Date.parse(latest) + 1).toISOString();
}
