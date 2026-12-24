import { artworkLink } from '../integrations/phixiv/link';
import { hasDeferredImages } from './attachment-summary';
import { pixivMasterPath, validPixivMasterPath } from './pixiv';
import { pixivArtworkId } from './pixiv-url';
import type { Favorite } from './types';

type ViewingLinks = { phixivUrl?: string; phixivImageUrl?: string };

// Web・拡張・PC版MCP・クラウドMCPの共通登録表。DOMやブラウザの権限には依存しない。
// 外すときは上のimportと登録行を削除する。既存ファイルの共有設定は引き続き読める。
const viewingLinks: { phixiv?: (url: string, path?: string) => ViewingLinks | undefined } = {
  phixiv: artworkLink,
};

export const phixivAvailable = !!viewingLinks.phixiv;

// 許可は共有先ごとに端末内で管理する。URLの言語や形式が違っても同じ作品として扱う。
export type ArtworkScope = { phixiv?: boolean; phixivImages?: boolean; artworkGrants?: string[] };

export function artworkSharingId(post: Favorite) {
  if (post.kind === 'bookmark' && !post.file && !post.deletedAt && !post.trashedAt)
    return pixivArtworkId(post.url);
}

export function artworkGranted(post: Favorite, scope: ArtworkScope) {
  const id = artworkSharingId(post);
  return (
    !!id &&
    phixivAvailable &&
    scope.phixiv === true &&
    Array.isArray(scope.artworkGrants) &&
    scope.artworkGrants.includes(id)
  );
}

export const validArtworkId = (value: unknown): value is string =>
  typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value);

export function changeArtworkGrants(scope: ArtworkScope, id: string, permitted: boolean): string[] {
  if (!validArtworkId(id)) throw new Error('invalid artwork id');
  const grants = new Set(
    Array.isArray(scope.artworkGrants) ? scope.artworkGrants.filter(validArtworkId) : [],
  );
  if (permitted) grants.add(id);
  else grants.delete(id);
  return [...grants];
}

// 表紙を消した作品や手動で画像を添付したカードは、その背後の画像情報も共有しない。
// 一覧にだけ表示した一時的な画像や、外部サービスへの照会は使わない。
export function phixivImagePath(post: Favorite) {
  if (!phixivAvailable || post.kind !== 'bookmark' || post.file || post.deletedAt || post.trashedAt) return;
  // 一覧の軽量データでは、添付の本体を遅延読み込みする場合もある。
  if (post.attachments || hasDeferredImages(post) || post.pixiv?.coverCleared || post.pageImage === '')
    return;
  const id = pixivArtworkId(post.url);
  if (!id) return;
  return pixivMasterPath(id, post.pixiv?.previewUrl) ?? pixivMasterPath(id, post.pixiv?.coverSource);
}

// プラグインを外した環境でも既存の索引は検査できる。
export function validPhixivImagePath(url: string | undefined, path: unknown): path is string {
  const id = typeof url === 'string' && pixivArtworkId(url);
  return !!id && validPixivMasterPath(id, path);
}

export function phixivLink(
  url: string | undefined,
  enabled: boolean | undefined,
  images?: boolean,
  path?: string,
): ViewingLinks {
  if (enabled !== true || typeof url !== 'string') return {};
  return viewingLinks.phixiv?.(url, images === true ? path : undefined) ?? {};
}
