import type { AppPlatform } from '../lib/app-platform';
import type { GuideEntry } from '../lib/guide-search';
import type { SettingsTab } from '../lib/guide-settings';
import { uiText } from '../lib/i18n';
import type { IconName } from './elements';

export type { SettingsTab } from '../lib/guide-settings';
export type SettingsSection = readonly [SettingsTab, string, IconName];

// タブの見出しと、縦に並べるモバイルの項目を同じ定義から作る。
// デモでは保存先の説明を表示しても接続は無効のままにする。
export function settingsSections(platform: AppPlatform) {
  const sections: SettingsSection[] = [
    ['general', uiText('基本設定', 'General'), 'heart'],
    ['advanced', uiText('詳細設定', 'Advanced'), 'settings'],
  ];
  const sharing = platform.supports('browserSharing');
  const browser = sharing || platform.supports('socialCapture');
  if (browser)
    sections.push([
      'social',
      sharing ? uiText('スマホから保存', 'Save from phone') : uiText('SNS連携', 'Social sites'),
      'link',
    ]);
  if (browser || platform.supports('cloudSync'))
    sections.push(['storage', uiText('保存先と同期', 'Storage & sync'), 'cloud']);
  if (platform.supports('aiSettings') || platform.target === 'mobile-preview')
    sections.push(['ai', uiText('AI連携', 'AI integration'), 'sparkle']);
  sections.push(['data', uiText('バックアップとデータ管理', 'Backups & data'), 'download']);
  return sections;
}

// 検索候補とガイドの移動先が、各版で同じ行を指すようにする。
// 案内する項目がある場合も、移動前にその版の有効な項目一覧と照合する。
export const settingTargets = {
  storageSize: { guide: 'storage-size', browser: '.storage-size', mobile: '.open-health' },
  transfer: { guide: 'local-care', browser: '.guide-transfer', mobile: '.guide-transfer' },
  migration: { guide: 'migration', browser: '.import-heading', mobile: '.portable-transfers' },
  backup: { guide: 'backup', browser: '.backup-heading', mobile: '.settings-data' },
  profiles: { guide: 'profiles', browser: '.profile-menu', mobile: '.profile-list' },
  cloudAI: { guide: 'cloud-mcp', browser: '.mcp-remote', mobile: '.ai-settings' },
  images: { guide: 'pixiv-covers', browser: '[data-setting=artworkCovers]', mobile: '.settings-images' },
  storage: { guide: 'sync', mobile: '.settings-storage' },
  sidebar: { guide: 'side-panel', browser: '.side-panel-preferences' },
  newTabHome: { guide: 'new-tab-home', browser: '#new-tab-home-settings' },
  quickSearch: { guide: 'quick-search', browser: '.quick-search-settings' },
  iphone: { guide: 'iphone', browser: '.shortcut-guide' },
  pins: { guide: 'pin-order', browser: '.pin-display' },
  domainTags: { guide: 'advanced', browser: '[data-setting=domainTags]' },
};

const guideTargets = new Map<string, { browser?: string; mobile?: string }>(
  Object.values(settingTargets).map((row) => [row.guide, row]),
);
// 別の説明からも開く項目。モバイルの復元は通常のバックアップ画面から行う。
guideTargets.set('storage-restore', { browser: settingTargets.migration.browser });
guideTargets.set('new-tab', settingTargets.quickSearch);
guideTargets.set('new-tab-suggestions', settingTargets.quickSearch);
guideTargets.set('new-tab-visibility', settingTargets.newTabHome);
guideTargets.set('video-thumbnails', { mobile: settingTargets.images.mobile });

export function guideSettingSelector(
  layout: 'browser' | 'mobile',
  tab: SettingsTab,
  entry: Pick<GuideEntry, 'anchor' | 'section'>,
  target: string,
) {
  for (const id of [target, entry.anchor, entry.section]) {
    const selector = guideTargets.get(id)?.[layout];
    if (selector) return selector;
  }
  // ブラウザのタブに当たる入口が、モバイルでは独立したボタン。
  if (layout === 'mobile') {
    if (tab === 'storage') return settingTargets.storage.mobile;
    if (tab === 'data') return settingTargets.backup.mobile;
  }
}
