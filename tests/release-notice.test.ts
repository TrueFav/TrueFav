import assert from 'node:assert/strict';
import { test } from 'node:test';
import { releaseNoticeState } from '../src/lib/release-notice';

test('更新後は設定を見直せる。新規利用と既読時には案内を重ねない', () => {
  assert.equal(releaseNoticeState(false, false, false, false), 'skip');
  assert.equal(releaseNoticeState(false, true, false, false), 'show');
  assert.equal(releaseNoticeState(true, false, false, false), 'show');
  assert.equal(releaseNoticeState(true, true, false, true), 'hidden');
  assert.equal(releaseNoticeState(true, true, true, false), 'skip');
});
