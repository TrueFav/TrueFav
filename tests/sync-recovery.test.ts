import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkCloudStatus, SyncRecovery } from '../src/lib/sync-recovery';
import { syncAdvice } from '../src/ui/sync-status';

test('Drive・Dropboxの容量不足と通信制限・権限不足を区別し、応答の内容は表示しない', () => {
  const details = [
    [403, { errors: [{ reason: 'storageQuotaExceeded' }] }, /クラウドの空き容量/, /ファイルを残し/],
    [409, { path: { reason: { '.tag': 'insufficient_space' } } }, /クラウドの空き容量/, /ファイルを残し/],
    [409, { path: { '.tag': 'insufficient_space' } }, /クラウドの空き容量/, /ファイルを残し/],
    [403, { errors: [{ reason: 'userRateLimitExceeded' }] }, /通信回数/, /しばらく待って/],
    [409, { path_write: { '.tag': 'too_many_write_operations' } }, /通信回数/, /しばらく待って/],
    [429, {}, /通信回数/, /しばらく待って/],
    [409, { path: { '.tag': 'no_write_permission' } }, /操作を拒否/, /アカウント/],
    [403, {}, /操作を拒否/, /アカウント/],
    [503, {}, /クラウドでエラー/, /しばらく待って/],
  ] as const;
  for (const [status, info, problem, action] of details) {
    const body = JSON.stringify({ error: { ...info, message: 'private@example.invalid' } });
    assert.throws(
      () => checkCloudStatus(status, body),
      (error) => {
        assert(error instanceof SyncRecovery);
        assert.match(error.message, problem);
        assert.match(error.advice, action);
        assert.doesNotMatch(error.message + error.advice, /private|example/);
        return true;
      },
    );
  }
  // 競合、認証切れ、ファイルなし、未対応の形式は、それぞれ従来の判定へ戻す。
  for (const status of [401, 404, 409, 412]) {
    checkCloudStatus(status, 'broken');
    checkCloudStatus(status, JSON.stringify({ error: { path: { '.tag': 'conflict' } } }));
  }
});

test('具体的な復旧手順は同期担当のエラー表示に限り、再認証の操作を上書きしない', () => {
  const base = { provider: 'dropbox', recovery: '専用の案内' } as const;
  assert.equal(syncAdvice({ ...base, status: 'error' }), base.recovery);
  assert.equal(syncAdvice({ ...base, status: 'error', needsReconnect: true }), '');
  assert.equal(syncAdvice({ ...base, status: 'standby' }), '');
  assert.equal(syncAdvice({ ...base, status: 'connected' }), '');
});
