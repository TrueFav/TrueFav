// Chrome専用の更新でWeb版などの既読状態をリセットしない。
export const sharedNoticeVersion = '0.20.0';
export const updatedKey = 'truefav-updated-to';

export function noticeFor(hasPagePanel: boolean) {
  const version = hasPagePanel ? '0.20.1' : sharedNoticeVersion;
  return { version, dismissedKey: 'truefav:notice:' + version };
}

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
