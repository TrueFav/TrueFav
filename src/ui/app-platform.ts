import { appPlatform } from '../lib/app-platform';
import { inProfile } from '../lib/profile-context';
import { isDemo, web } from './library-state';

// プロファイルの選択は起動時に確定する。デモと追加プロファイルはメインの機能を起動しない。
export function browserPlatform() {
  return appPlatform(web ? 'web' : 'extension', { demo: isDemo, profile: inProfile() });
}
