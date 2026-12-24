import { uiText } from './i18n';
import { mergedDate } from './library-record';
import { checkPack, groupOf, matches, type FileStamp } from './packed-format';
import { mixedVersions } from './sync-recovery';
import type { Favorite } from './types';
import { UserError } from './user-error';
import { deletionMarker } from './validation';

export type MigrationChoice = 'old' | 'packed';
export interface MigrationConflict {
  readonly old: Favorite;
  readonly packed: Favorite;
  readonly local?: Favorite;
  readonly singleStamp: FileStamp;
  readonly packStamp: FileStamp;
}
export type MigrationReview = ReadonlyMap<string, MigrationConflict>;
export interface MigrationApproval {
  readonly review: MigrationReview;
  readonly choices: ReadonlyMap<string, MigrationChoice>;
}

// 手元の未送信分は選択の対象外。通常の端末対クラウドの照合で別に扱う。
export function migrationConflicts(
  copies: ReadonlyMap<string, Favorite>,
  changedSources: ReadonlyMap<string, Favorite>,
  received: ReadonlyMap<string, Favorite>,
  local: ReadonlyMap<string, Favorite>,
  files: ReadonlyMap<string, FileStamp>,
): MigrationReview {
  const conflicts = new Map<string, MigrationConflict>();
  function compare(id: string, packed: Favorite, sameSource: boolean) {
    const old = received.get(id);
    checkPack(old);
    // 移行中、同じ個別ファイルを旧端末が編集した場合は従来と同様に更新を引き継ぐ。
    // 古い再送や削除の巻き戻しは日時だけで採用しない。
    if (sameSource) {
      if (old.updatedAt > packed.updatedAt) return;
      if (
        old.updatedAt === packed.updatedAt &&
        !(packed.deletedAt && !old.deletedAt) &&
        !(packed.trashedAt && !old.trashedAt && !old.deletedAt)
      )
        return;
    } else if (JSON.stringify(old) === JSON.stringify(packed)) return;
    const singleStamp = files.get(id + '.json');
    const packStamp = files.get(groupOf(id));
    checkPack(singleStamp && packStamp);
    conflicts.set(id, { old, packed, local: local.get(id), singleStamp, packStamp });
  }
  for (const [id, copy] of copies) compare(id, copy, false);
  for (const [id, copy] of changedSources) compare(id, copy, true);
  return conflicts;
}

export function changedReview() {
  return new UserError(
    uiText(
      '比較した内容が変わりました。「今すぐ同期」で再確認してください。',
      'The compared copies changed. Select Sync now to check again.',
    ),
  );
}

// ファイル名だけでは同じアカウント・版・内容である保証はない。
// 接続を維持する担当タブからの選択だけを受け、再取得した全組と手元の版を照合する。
export function applyMigrationReview(
  review: MigrationReview,
  approval: MigrationApproval | undefined,
  received: Map<string, Favorite>,
) {
  if (!review.size) {
    if (approval) throw changedReview();
    return;
  }
  if (!approval || approval.review.size !== review.size || approval.choices.size !== review.size)
    throw mixedVersions();
  const selected = new Map<string, Favorite>();
  for (const [id, current] of review) {
    const shown = approval.review.get(id);
    const choice = approval.choices.get(id);
    if (
      !shown ||
      (choice !== 'old' && choice !== 'packed') ||
      !matches(shown.singleStamp, current.singleStamp) ||
      !matches(shown.packStamp, current.packStamp) ||
      JSON.stringify(shown.local) !== JSON.stringify(current.local) ||
      JSON.stringify(shown.old) !== JSON.stringify(current.old) ||
      JSON.stringify(shown.packed) !== JSON.stringify(current.packed)
    )
      throw mixedVersions();

    // 選ばなかった版が別の端末に残っていても、次回の照合で選択を覆さない。
    // 第三の編集を受信時刻で押し流さないよう、比較した両版の直後の時刻にする。
    const winner = current[choice];
    const updatedAt = mergedDate(current.old, current.packed);
    selected.set(id, winner.purged ? deletionMarker(winner.kind, id, updatedAt) : { ...winner, updatedAt });
  }
  for (const [id, post] of selected) received.set(id, post);
}
