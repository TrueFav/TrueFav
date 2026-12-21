import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  dismissedKey,
  noticeVersion,
  previousNoticeVersion,
  releaseNoticeState,
} from '../src/lib/release-notice';

test('0.19.8の既読状態を保持し、新しい更新案内を別に扱う', () => {
  const flags = new Set(['truefav:notice:0.19.8']);
  assert.equal(noticeVersion, '0.19.9');
  assert.equal(dismissedKey, 'truefav:notice:0.19.9');
  assert.ok(flags.has('truefav:notice:' + previousNoticeVersion));
  assert.equal(releaseNoticeState(true, false, false, flags.has(dismissedKey)), 'show');
  flags.add(dismissedKey);
  assert.equal(releaseNoticeState(true, false, false, flags.has(dismissedKey)), 'hidden');
  assert.ok(flags.has('truefav:notice:0.19.8'));
});

test('更新後は設定を見直せる。新規利用と既読時には案内を重ねない', () => {
  assert.equal(releaseNoticeState(false, false, false, false), 'skip');
  assert.equal(releaseNoticeState(false, true, false, false), 'show');
  assert.equal(releaseNoticeState(true, false, false, false), 'show');
  assert.equal(releaseNoticeState(true, true, false, true), 'hidden');
  assert.equal(releaseNoticeState(true, true, true, false), 'skip');
});
