import assert from 'node:assert/strict';
import test from 'node:test';
import { appPlatform, type AppPlatform } from '../src/lib/app-platform';
import { guideSettings } from '../src/lib/guide-settings';
import { settingQuery, settingTerms } from '../src/lib/settings-terms';
import { guideSettingSelector, settingsSections } from '../src/ui/settings-sections';

test('検索語は一度解釈し、表記ゆれと複数語を同じ設定の候補に照合する', () => {
  const query = settingQuery('  ＣｈａｔＧＰＴ　 Claude   ');
  assert.deepEqual(query.words, ['chatgpt', 'claude']);
  assert.ok(query.matches(settingTerms.cloudAI));
  assert.ok(!query.matches(settingTerms.profiles));
  for (const input of ['端末認証', 'fingerprint', '지문', '指纹', '指紋'])
    assert.ok(settingQuery(input).matches(settingTerms.profiles), input);
  for (const input of ['ファビコン', 'site icon', '파비콘', '网站图标', '網站圖示'])
    assert.ok(settingQuery(input).matches(settingTerms.icons), input);
  assert.ok(settingQuery('スマホを買い替えた？').matches(settingTerms.transfer));
  assert.ok(settingQuery('size').matches(settingTerms.storageSize));
  assert.ok(settingQuery('　').matches(''));
  assert.ok(!settingQuery('同期').matches('下書き', '同期とバックアップ'));
  assert.ok(settingQuery('同期 書きかけ').matches('下書き', '同期とバックアップ'));
});

function destination(platform: AppPlatform, section: string, anchor = section, target = anchor) {
  const entry = { section, anchor, title: '', body: '' };
  const surface = platform.target === 'web' || platform.target === 'extension' ? platform.target : 'mobile';
  const tab = guideSettings(entry, surface);
  if (!tab || !settingsSections(platform).some(([id]) => id === tab)) return;
  return guideSettingSelector(surface === 'mobile' ? 'mobile' : 'browser', tab, entry, target);
}

test('同じガイドの段落から各版の設定を開き、節や章より該当する段落を優先する', () => {
  const web = appPlatform('web');
  const mobile = appPlatform('android', { mobileBridge: true, cloudBridge: true });
  for (const [section, anchor, target, browser, phone] of [
    ['backup', 'backup', 'storage-size', '.storage-size', '.open-health'],
    ['backup', 'backup', 'storage-restore', '.import-heading', '.settings-data'],
    ['backup', 'local-care', 'local-care-p1', '.guide-transfer', '.guide-transfer'],
    ['migration', 'migration', 'migration-p1', '.import-heading', '.portable-transfers'],
    ['profiles', 'profiles', 'profiles-p1', '.profile-menu', '.profile-list'],
    ['cloud-mcp', 'chatgpt', 'chatgpt-p1', '.mcp-remote', '.ai-settings'],
    ['social', 'pixiv-covers', 'pixiv-covers-p1', '[data-setting=artworkCovers]', '.settings-images'],
  ]) {
    assert.equal(destination(web, section, anchor, target), browser);
    assert.equal(destination(mobile, section, anchor, target), phone);
  }
});

test('他の版にしかない機能や未対応プロファイルへの移動は案内しない', () => {
  const mobile = appPlatform('android', { cloudBridge: true });
  const profile = appPlatform('android', { cloudBridge: true, profile: true });
  assert.equal(destination(mobile, 'sync'), '.settings-storage');
  assert.equal(destination(profile, 'sync'), undefined);
  assert.equal(destination(profile, 'cloud-mcp'), undefined);
  assert.equal(destination(mobile, 'social', 'video-thumbnails'), '.settings-images');
  assert.equal(destination(appPlatform('web'), 'social', 'video-thumbnails'), undefined);
  assert.equal(destination(appPlatform('web'), 'mobile', 'iphone'), '.shortcut-guide');
  assert.equal(destination(mobile, 'mobile', 'iphone'), undefined);
  for (const anchor of ['quick-search']) {
    assert.equal(destination(appPlatform('extension'), 'chrome', anchor), '.quick-search-settings');
    assert.equal(destination(appPlatform('web'), 'chrome', anchor), undefined);
    assert.equal(destination(mobile, 'chrome', anchor), undefined);
  }
  for (const anchor of ['new-tab', 'new-tab-suggestions', 'new-tab-home', 'new-tab-visibility']) {
    assert.equal(destination(appPlatform('extension'), 'chrome', anchor), '#new-tab-home-settings');
    assert.equal(destination(appPlatform('web'), 'chrome', anchor), undefined);
    assert.equal(destination(mobile, 'chrome', anchor), undefined);
  }
});
