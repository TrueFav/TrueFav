// 画面が利用できる機能。対応していても、実行時の許可やアカウント確認は各操作で行う。
// スマホ幅のWeb版とOSのアプリは、画面の幅やユーザーエージェントでは区別しない。
export type AppTarget = 'web' | 'extension' | 'android' | 'ios' | 'mobile-preview';

export type Capability =
  | 'libraryPlugins'
  | 'multiSelect'
  | 'linkChecks'
  | 'browserSharing'
  | 'socialCapture'
  | 'socialFeeds'
  | 'aiSettings'
  | 'cloudSync'
  | 'profileSync'
  | 'widgets'
  | 'deviceNotifications'
  | 'fileHandoff'
  | 'linkHandoff'
  | 'homeWidget'
  | 'quickWidget';

export interface AppPlatform {
  readonly target: AppTarget;
  supports(capability: Capability): boolean;
}

interface Environment {
  demo?: boolean;
  profile?: boolean;
  // ネイティブ版では対応プラグインが登録されていることも必要。
  mobileBridge?: boolean;
  cloudBridge?: boolean;
}

export function appPlatform(target: AppTarget, environment: Environment = {}): AppPlatform {
  const capabilities = new Set<Capability>();
  const browser = target === 'web' || target === 'extension';
  const native = target === 'android' || target === 'ios';
  capabilities.add('multiSelect');
  if (browser) {
    capabilities.add(target === 'web' ? 'browserSharing' : 'socialCapture');
    capabilities.add('aiSettings');
  }
  if (!environment.demo && (browser || (native && environment.cloudBridge))) capabilities.add('profileSync');
  if (!environment.demo && !environment.profile) {
    if (browser || (native && environment.mobileBridge)) capabilities.add('socialFeeds');
    capabilities.add('libraryPlugins');
    if (browser || native) capabilities.add('linkChecks');
    if (browser || (native && environment.cloudBridge)) capabilities.add('cloudSync');
    if (native) capabilities.add('aiSettings');
    if (native && environment.mobileBridge) {
      capabilities.add('widgets');
      if (target === 'android') {
        capabilities.add('deviceNotifications');
        capabilities.add('quickWidget');
        capabilities.add('homeWidget');
        capabilities.add('fileHandoff');
        capabilities.add('linkHandoff');
      }
    }
  }
  return { target, supports: (capability) => capabilities.has(capability) };
}
