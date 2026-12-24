import { uiText } from '../lib/i18n';
import type { Profile } from '../lib/profiles';
import type { SyncState } from '../lib/sync-progress';
import { otherTabInfo, syncCompletion, syncingLabel } from './sync-status';

const caption = (text: string) => uiText('クラウド同期　{0}', 'Cloud sync · {0}', text);
const offline = () => uiText('この端末ではオフ', 'Off on this device');

// 閉じた一覧について分かるのは、この端末の設定まで。開いている一覧の同期結果は使わない。
export function closedProfileSync(profile: Pick<Profile, 'account' | 'enabled'>, accountId?: string) {
  if (profile.account && profile.account !== accountId) {
    const reconnect = uiText('再接続が必要です', 'Reconnect to sync');
    return caption(profile.enabled ? reconnect : offline() + ' · ' + reconnect);
  }
  if (!profile.enabled || !profile.account) return caption(offline());
  return caption(uiText('この一覧を開くと同期します', 'Syncs when this library is open'));
}

// 接続が成功しただけでは全件の反映を保証できない。完了日時は記録がある場合だけ添える。
export function openProfileSync(sync: SyncState, destination?: string) {
  if (sync.status === 'local') return caption(offline());
  if (sync.status === 'standby')
    return caption(otherTabInfo(sync)?.label ?? uiText('接続状態を確認中…', 'Checking connection…'));
  let state: string;
  if (sync.status === 'error')
    state = sync.needsReconnect
      ? uiText('再接続が必要です', 'Reconnect to sync')
      : uiText('同期エラー', 'Sync error');
  else if (sync.status === 'connecting') state = uiText('接続しています…', 'Connecting…');
  else if (sync.status === 'syncing') state = syncingLabel(sync, true);
  else if (sync.pendingMemoCount) state = uiText('メモの確認が必要です', 'Review conflicting notes');
  else state = uiText('接続済み', 'Connected');

  const completed = sync.lastSynced && syncCompletion(sync);
  return caption([destination, state, completed].filter(Boolean).join(' · '));
}
