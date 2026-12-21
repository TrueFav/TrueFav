// 起動時の照合と同期状況の変更はWeb版と拡張版の両方に案内する。
export const noticeVersion = '0.20.2';
export const dismissedKey = 'truefav:notice:' + noticeVersion;
export const updatedKey = 'truefav-updated-to';

export function releaseNoticeState(
  hasCards: boolean,
  updated: boolean,
  firstRun: boolean,
  dismissed: boolean,
) {
  if (dismissed) return 'hidden';
  // 新規利用時は以後カードを追加しても更新扱いにならないよう記録する。
  if (firstRun || (!hasCards && !updated)) return 'skip';
  return 'show';
}
