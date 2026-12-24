import test from 'node:test';
import assert from 'node:assert/strict';
import { elapsedBackupDays } from '../src/lib/backup-age';

test('バックアップの経過表示は完了後の24時間単位。未記録、時計の逆行、異常な日時は対象外', () => {
  const day = 86_400_000,
    now = day * 20000;
  assert.equal(elapsedBackupDays(now, now), 0);
  assert.equal(elapsedBackupDays(now - day + 1, now), 0);
  assert.equal(elapsedBackupDays(now - day, now), 1);
  assert.equal(elapsedBackupDays(now - 90 * day, now), 90);
  for (const t of [0, -1, NaN, Infinity, now + day]) assert.equal(elapsedBackupDays(t, now), undefined);
});
