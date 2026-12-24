import type { AppPlatform } from '../lib/app-platform';
import { uiText } from '../lib/i18n';
import type { IconName } from './elements';

export type SettingsTab = 'general' | 'advanced' | 'social' | 'storage' | 'ai' | 'data';
type Section = readonly [SettingsTab, string, IconName];

// タブの見出しと、縦に並べるモバイルの項目を同じ定義から作る。
// デモでは保存先の説明を表示しても接続は無効のままにする。
export function settingsSections(platform: AppPlatform) {
  const sections: Section[] = [
    ['general', uiText('基本設定', 'General'), 'heart'],
    ['advanced', uiText('詳細設定', 'Advanced'), 'settings'],
  ];
  const browser = platform.supports('browserSharing') || platform.supports('socialCapture');
  if (browser)
    sections.push([
      'social',
      platform.supports('browserSharing')
        ? uiText('スマホから保存', 'Save from phone')
        : uiText('SNS連携', 'Social sites'),
      'link',
    ]);
  if (browser || platform.supports('cloudSync'))
    sections.push(['storage', uiText('保存先と同期', 'Storage & sync'), 'cloud']);
  if (platform.supports('aiSettings') || platform.target === 'mobile-preview')
    sections.push(['ai', uiText('AI連携', 'AI integration'), 'sparkle']);
  sections.push(['data', uiText('バックアップとデータ管理', 'Backups & data'), 'download']);
  return sections;
}
