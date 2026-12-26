import type { EmbedTarget } from '../integrations/embeds/contract';
import type { ShortService } from '../integrations/embeds/short-embed';
import { inProfile } from './profile-context';

// 表示方式を変更したりプラグインを増やしたりしても、自動接続先を増やさない。
const optionalPreviews = new Set<EmbedTarget['network']>(['youtube', 'bluesky', 'misskey', 'mastodon']);

// 同期・バックアップ・別のプロファイルに埋め込みの通信許可を引き継がない。
export function detailPreference(target: EmbedTarget) {
  if (inProfile() || target.mode !== 'frame' || !optionalPreviews.has(target.network)) return;
  return devicePreference('truefav.detailPreview.v1.' + target.network);
}

// 詳細だけの設定は一覧での接続許可として流用しない。説明や対象を広げる場合は再確認する。
export function xCardPreference() {
  if (inProfile()) return;
  return devicePreference('truefav.xCardPreview.v1');
}

// 一覧から自動で接続する先は、利用者が選んだサービスに限定する。
// 従来のXの許可は同じ範囲で引き継ぐ。詳細だけの許可は別に確認する。
export function cardPreference(target: EmbedTarget) {
  if (inProfile() || target.mode === 'external') return;
  return target.network === 'x'
    ? xCardPreference()
    : devicePreference('truefav.cardPreview.v1.' + target.network);
}

// 投稿IDのないリンクの確認には短縮元への通信が必要。通常の投稿に対する許可は使わない。
export function shortPreference(service: ShortService) {
  if (inProfile()) return;
  return devicePreference('truefav.shortPreview.v1.' + service);
}

export function shortPreferenceEvent(service: ShortService) {
  return 'truefav-short-change-' + service;
}

function devicePreference(key: string) {
  return {
    key,
    enabled() {
      try {
        return !inProfile() && localStorage.getItem(key) === 'allow';
      } catch {
        return false;
      }
    },
    set(enabled: boolean) {
      try {
        if (enabled && !inProfile()) localStorage.setItem(key, 'allow');
        else localStorage.removeItem(key);
        return this.enabled() === enabled;
      } catch {
        return false;
      }
    },
  };
}
