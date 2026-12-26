import test from 'node:test';
import assert from 'node:assert/strict';
import { guideSettings, webSettingsHash, webSettingsTab } from '../src/lib/guide-settings';

function topic(section: string, anchor = section) {
  return { section, anchor, title: 'title', body: 'body' };
}

test('ガイドの移動先は現在の版で選べる設定に限る', () => {
  const capture = topic('social', 'capture-check');
  const phone = topic('mobile', 'iphone');
  const quick = topic('chrome', 'quick-search');
  assert.equal(webSettingsHash(capture), undefined);
  assert.equal(guideSettings(capture, 'extension'), 'social');
  assert.equal(guideSettings(capture, 'mobile'), undefined);
  assert.equal(guideSettings(phone, 'extension'), undefined);
  assert.equal(guideSettings(phone, 'web'), 'social');
  assert.equal(guideSettings(quick, 'extension'), 'advanced');
  assert.equal(webSettingsHash(quick), undefined);
  assert.equal(guideSettings(topic('mcp'), 'mobile'), undefined);
  assert.equal(guideSettings(topic('cloud-mcp'), 'mobile'), 'ai');
});

test('ガイドからWeb版へ渡すのはタブ名だけ。検索語・URL・操作の指定は受け付けない', () => {
  for (const [section, tab] of Object.entries({
    sync: 'storage',
    backup: 'data',
    profiles: 'general',
    mobile: 'social',
    'cloud-mcp': 'ai',
  })) {
    assert.equal(webSettingsTab(webSettingsHash(topic(section))!), tab);
  }
  assert.equal(webSettingsTab(webSettingsHash(topic('social', 'video-thumbnails'))!), 'advanced');
  for (const invalid of [
    '',
    '#phone-setup',
    '#help-settings-sync',
    '#help-settings-ai?token=x',
    '#help-settings-data/delete',
    '#help-settings-https://example.org',
  ]) {
    assert.equal(webSettingsTab(invalid), undefined);
  }
});
