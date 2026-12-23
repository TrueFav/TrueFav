import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cloudAdapter } from '../src/integrations/cloud';
import { CloudCheckUnavailable, CloudUnauthorized } from '../src/lib/cloud-auth';
import { SyncAccount } from '../src/lib/sync-account';

const drive = {
  provider: 'googledrive' as const,
  address: 'fixture@example.org',
  clientId: 'example.apps.googleusercontent.com',
  token: 'fixture',
};

test('Web版のDriveは期限前の拒否と通常の期限切れを区別し、認証に失敗したら選択し直す', () => {
  const account = new SyncAccount();
  account.credentials = { ...drive, expiresAt: Date.now() + 60_000 };
  assert.equal(account.webSession?.needsLogin, false);
  assert.equal(account.loginFailed(false), undefined);
  assert.equal(account.waitingForLogin, false);
  account.invalid = true;
  assert.match(account.loginFailed(false)!, /Google Drive/);
  assert.equal(account.loginMode, 'resume');
  assert.equal(account.waitingForLogin, true);
  account.loginFailed(true);
  assert.equal(account.loginMode, 'choose');

  const expired = new SyncAccount();
  expired.credentials = { ...drive, expiresAt: Date.now() + 5000 };
  assert.equal(expired.loginFailed(false), undefined);
  assert.equal(expired.waitingForLogin, true);
  assert.equal(expired.loginMode, 'resume');
});

test('拡張での非対話認証の再試行は対応する保存先とエラーに限る', () => {
  const google = cloudAdapter('googledrive');
  const offline = new CloudCheckUnavailable('offline');
  const rejected = new CloudUnauthorized('rejected');
  assert.equal(google.retrySilentLogin?.(offline), true);
  assert.equal(google.retrySilentLogin?.(rejected), true);
  assert.equal(google.retrySilentLogin?.(new Error()), false);
  const dropbox = cloudAdapter('dropbox');
  assert.ok(!dropbox.retrySilentLogin?.(offline));
  assert.ok(!dropbox.retrySilentLogin?.(rejected));
  const account = new SyncAccount();
  account.credentials = { ...drive, provider: 'dropbox' };
  account.invalid = true;
  assert.equal(account.loginFailed(false), undefined);
  assert.equal(account.waitingForLogin, false);
  assert.equal(account.loginMode, undefined);
});
