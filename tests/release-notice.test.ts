import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dismissedKey, noticeVersion, releaseNoticeState } from '../src/lib/release-notice';

test('Web版と拡張版で以前の更新を既読にしていても0.29.0の更新案内を一度ずつ表示する', () => {
  const flags = new Set([
    'truefav:notice:0.20.0',
    'truefav:notice:0.20.1',
    'truefav:notice:0.20.2',
    'truefav:notice:0.20.3',
    'truefav:notice:0.20.4',
    'truefav:notice:0.20.5',
    'truefav:notice:0.20.6',
    'truefav:notice:0.21.0',
    'truefav:notice:0.21.1',
    'truefav:notice:0.21.2',
    'truefav:notice:0.21.3',
    'truefav:notice:0.21.4',
    'truefav:notice:0.21.5',
    'truefav:notice:0.22.0',
    'truefav:notice:0.22.1',
    'truefav:notice:0.22.2',
    'truefav:notice:0.22.3',
    'truefav:notice:0.22.4',
    'truefav:notice:0.23.0',
    'truefav:notice:0.23.1',
    'truefav:notice:0.23.2',
    'truefav:notice:0.23.3',
    'truefav:notice:0.24.0',
    'truefav:notice:0.24.1',
    'truefav:notice:0.25.0',
    'truefav:notice:0.25.1',
    'truefav:notice:0.25.2',
    'truefav:notice:0.25.3',
    'truefav:notice:0.25.4',
    'truefav:notice:0.25.5',
    'truefav:notice:0.25.6',
    'truefav:notice:0.25.7',
    'truefav:notice:0.25.8',
    'truefav:notice:0.26.0',
    'truefav:notice:0.26.1',
    'truefav:notice:0.26.2',
    'truefav:notice:0.27.0',
    'truefav:notice:0.27.1',
    'truefav:notice:0.27.2',
    'truefav:notice:0.27.3',
    'truefav:notice:0.28.0',
    'truefav:notice:0.28.1',
    'truefav:notice:0.28.2',
  ]);
  assert.equal(noticeVersion, '0.29.0');
  assert.equal(dismissedKey, 'truefav:notice:0.29.0');
  assert.equal(releaseNoticeState(true, false, false, flags.has(dismissedKey)), 'show');
  flags.add(dismissedKey);
  assert.equal(releaseNoticeState(true, false, false, flags.has(dismissedKey)), 'hidden');
});

test('更新後は設定を見直せる。新規利用と既読時には案内を重ねない', () => {
  assert.equal(releaseNoticeState(false, false, false, false), 'skip');
  assert.equal(releaseNoticeState(false, true, false, false), 'show');
  assert.equal(releaseNoticeState(true, false, false, false), 'show');
  assert.equal(releaseNoticeState(true, true, false, true), 'hidden');
  assert.equal(releaseNoticeState(true, true, true, false), 'skip');
});
