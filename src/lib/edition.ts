import { uiText } from './i18n';
import { storeId } from './launcher-protocol';

// public/manifest.json の公開鍵から得られる開発版の ID。未知の ID をストア版と誤認しない。
export const developmentId = 'chjbmbmflcfhjdnaanlibjfdmbakmbbj';

export function identifyEdition(demo: boolean, web: boolean, extensionId?: string) {
  if (demo) return 'demo';
  if (web) return 'web';
  if (extensionId === storeId) return 'chrome-store';
  if (extensionId === developmentId) return 'chrome-dev';
  return 'extension';
}

export type Edition = ReturnType<typeof identifyEdition>;

export function editionName(edition: Edition) {
  switch (edition) {
    case 'demo':
      return uiText('デモ', 'Demo');
    case 'web':
      return uiText('Web版', 'Web');
    case 'chrome-store':
      return uiText('Chrome ストア版', 'Chrome Store');
    case 'chrome-dev':
      return uiText('Chrome 開発版', 'Chrome Dev');
    case 'extension':
      return uiText('拡張版', 'Extension');
  }
}
