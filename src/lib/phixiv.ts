import { artworkLink } from '../integrations/phixiv/link';

// Web・拡張・PC版MCP・クラウドMCPの共通登録表。DOMやブラウザの権限には依存しない。
// 外すときは上のimportと登録行を削除する。既存ファイルの共有設定は引き続き読める。
const viewingLinks: { phixiv?: (url: string) => string | undefined } = {
  phixiv: artworkLink,
};

export const phixivAvailable = !!viewingLinks.phixiv;
export function phixivLink(url: string | undefined, enabled: boolean | undefined): { phixivUrl?: string } {
  if (enabled !== true || typeof url !== 'string') return {};
  const phixivUrl = viewingLinks.phixiv?.(url);
  return phixivUrl ? { phixivUrl } : {};
}
