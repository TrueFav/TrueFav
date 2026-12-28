import type { GuideEntry } from './guide-search';

export type SettingsTab = 'general' | 'advanced' | 'social' | 'storage' | 'ai' | 'data';
export type GuideSurface = 'web' | 'extension' | 'mobile';

// ガイドに登場する版と現在の利用環境が違えば、説明だけを表示する。
// 実際に開けるかは、各設定画面に存在するボタンでも確認する。
export function guideSettings(entry: GuideEntry, surface: GuideSurface): SettingsTab | undefined {
  switch (entry.anchor) {
    case 'guide-start-3':
    case 'web-cleanup':
      return surface === 'mobile' && entry.anchor === 'web-cleanup' ? undefined : 'storage';
    case 'advanced':
    case 'video-thumbnails':
    case 'pixiv-covers':
      return 'advanced';
    case 'side-panel':
    case 'quick-search':
    case 'new-tab':
    case 'new-tab-suggestions':
    case 'new-tab-home':
    case 'new-tab-visibility':
      return surface === 'extension' ? 'advanced' : undefined;
    case 'pin-order':
    case 'library-choice':
      return surface === 'mobile' ? undefined : 'general';
  }
  switch (entry.section) {
    case 'sync':
      return 'storage';
    case 'migration':
    case 'backup':
      return 'data';
    case 'profiles':
      return 'general';
    case 'cloud-mcp':
      return 'ai';
    case 'mcp':
      return surface === 'mobile' ? undefined : 'ai';
    case 'social':
      return surface === 'extension' ? 'social' : undefined;
    case 'mobile':
      return surface === 'web' ? 'social' : undefined;
  }
}

// 受け取れるのは設定タブの指定だけ。検索語や操作・任意のURLを渡さない。
const webLinks = new Map<SettingsTab, string>([
  ['general', '#help-settings-general'],
  ['advanced', '#help-settings-advanced'],
  ['social', '#help-settings-social'],
  ['storage', '#help-settings-storage'],
  ['data', '#help-settings-data'],
  ['ai', '#help-settings-ai'],
]);

export function webSettingsHash(entry: GuideEntry) {
  const tab = guideSettings(entry, 'web');
  return tab && webLinks.get(tab);
}

export function webSettingsTab(hash: string) {
  for (const [tab, link] of webLinks) if (hash === link) return tab;
}
