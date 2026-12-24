import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import { closedProfileSync, openProfileSync } from '../src/ui/profile-sync-summary';

test('クラウドの接続、完了日時、未解決のメモ、再認証待ち、他タブの同期を区別する', (t) => {
  const language = currentLanguage();
  t.after(() => setLanguage(language));
  setLanguage('ja');
  const lastSynced = '2026-12-01T00:00:00.000Z';
  const active = { status: 'connected', lastSynced } as const;
  assert.match(openProfileSync(active, 'Google Drive'), /クラウド同期.*Google Drive.*接続済み.*最終同期/);
  assert.doesNotMatch(openProfileSync({ status: 'connected' }, 'Dropbox'), /最終同期|完了/);
  assert.match(openProfileSync({ ...active, pendingMemoCount: 1 }), /メモの確認が必要.*前回の同期完了/);
  assert.match(openProfileSync({ status: 'syncing', fullCheck: 'startup' }), /起動時の全件照合中/);
  assert.match(openProfileSync({ status: 'error', lastSynced }), /同期エラー.*前回の同期完了/);
  assert.match(openProfileSync({ status: 'error', needsReconnect: true }), /再接続/);
  assert.match(openProfileSync({ status: 'standby', otherTab: 'syncing' }), /別のタブで同期中/);
  assert.doesNotMatch(openProfileSync({ status: 'standby', otherTab: 'unknown' }), /接続済み|完了/);
  assert.doesNotMatch(
    openProfileSync({ status: 'local', lastSynced }, 'Google Drive'),
    /Google|最終同期|接続済み/,
  );
});

test('閉じた一覧は登録済みの接続先だけで判断し、同期済みと表示しない。5言語で確認する', (t) => {
  const language = currentLanguage();
  t.after(() => setLanguage(language));
  const profile = { account: 'private', enabled: true };
  for (const [locale, labels] of Object.entries({
    ja: ['クラウド同期', '開くと同期', '再接続', 'オフ', '同期エラー'],
    en: ['Cloud sync', 'when this library is open', 'Reconnect', 'Off', 'Sync error'],
    ko: ['클라우드 동기화', '열면 동기화', '다시 연결', '꺼짐', '동기화 오류'],
    'zh-CN': ['云同步', '打开此收藏库', '重新连接', '关闭', '同步出错'],
    'zh-TW': ['雲端同步', '開啟此收藏庫', '重新連線', '關閉', '同步錯誤'],
  })) {
    setLanguage(locale);
    const [prefix, ready, reconnect, off, error] = labels;
    const closed = closedProfileSync(profile, profile.account);
    assert.ok(closed.includes(prefix) && closed.includes(ready));
    assert.ok(closedProfileSync(profile, 'main').includes(reconnect));
    const disconnected = closedProfileSync({ ...profile, enabled: false });
    assert.ok(disconnected.includes(off) && disconnected.includes(reconnect));
    assert.ok(closedProfileSync({ ...profile, enabled: false }, profile.account).includes(off));
    assert.ok(closedProfileSync({ enabled: false }).includes(off));
    assert.ok(openProfileSync({ status: 'error' }).includes(error));
  }
});
