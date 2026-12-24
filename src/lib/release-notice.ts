// 表示する版に合わせて更新内容の既読状態を分ける。
export const noticeVersion = '0.24.1';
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
