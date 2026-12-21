import assert from 'node:assert/strict';
import { test } from 'node:test';
import { noticeFor, releaseNoticeState } from '../src/lib/release-notice';

test('0.20.0を既読にしている場合、ページ内サイドバーのある版だけ新しい案内を表示する', () => {
  const flags = new Set(['truefav:notice:0.20.0']);
  const shared = noticeFor(false);
  assert.equal(shared.version, '0.20.0');
  assert.equal(releaseNoticeState(true, false, false, flags.has(shared.dismissedKey)), 'hidden');
  const { version, dismissedKey } = noticeFor(true);
  assert.equal(version, '0.20.1');
  assert.equal(dismissedKey, 'truefav:notice:0.20.1');
  assert.equal(releaseNoticeState(true, false, false, flags.has(dismissedKey)), 'show');
  flags.add(dismissedKey);
  assert.equal(releaseNoticeState(true, false, false, flags.has(dismissedKey)), 'hidden');
  assert.ok(flags.has(shared.dismissedKey));
});

test('更新後は設定を見直せる。新規利用と既読時には案内を重ねない', () => {
  assert.equal(releaseNoticeState(false, false, false, false), 'skip');
  assert.equal(releaseNoticeState(false, true, false, false), 'show');
  assert.equal(releaseNoticeState(true, false, false, false), 'show');
  assert.equal(releaseNoticeState(true, true, false, true), 'hidden');
  assert.equal(releaseNoticeState(true, true, true, false), 'skip');
});
