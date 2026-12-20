// 変更のない修正版で同じお知らせを繰り返さない。次の告知時だけ版と内容を更新する。
export const noticeVersion = '0.19.7';
export const previousNoticeVersion = '0.19.6';
export const updatedKey = 'truefav-updated-to';
export const dismissedKey = 'truefav:notice:' + noticeVersion;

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
