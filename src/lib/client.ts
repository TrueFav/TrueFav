// 画面から使う保存・読み込みの窓口。各操作の実装は repository.ts にある。

import { saveBookmark } from './repository';
import type { BookmarkDraft } from './types';
import type { MemoRevision } from './memo-revisions';

export {
  getMeta,
  supportsArticle,
  updatePageDetails,
  type ArticleVersion,
  listRecords,
  listLibraryRecords,
  listCardPins,
  setCardPin,
  loadAttachments,
  updateTrash,
  expiredInTrash,
  TRASH_TTL,
  listPosts,
  countPending,
  pendingKind,
  saveBookmark,
  saveNote,
  loadLocalFile,
  discardLegacyFile,
  loadFileCache,
  setFileCache,
  clearFileCache,
  findFileByDigest,
  isAutomaticOutput,
  getSettings,
  updateSettings,
  getCaptureActions,
  setCaptureActions,
  updateTags,
  applyBatchTags,
  MemoConflictError,
  updateMemo,
  readMemoDraft,
  changeMemoDraft,
  type MemoDraft,
  type DraftTarget,
  updateAnnotations,
  updateCardDetails,
  removePosts,
  subscribe,
  addDomainTags,
  listArticleIndexes,
  readArticleBodies,
  clearArticleIndex,
  listRevisitSites,
  setRevisitSite,
} from './repository';
export { checkLocalFileFormat } from './local-file-formats';
export type { FileCache } from './file-cache';

// 編集開始時にメモがなかった場合は空文字。新規作成の場合だけ元のメモがない。
export function saveBookmarkForm(
  draft: BookmarkDraft,
  removeBody: boolean,
  baseMemo: string | undefined,
  revision?: MemoRevision,
) {
  if (baseMemo === undefined) return saveBookmark(draft, 'new');
  const article = removeBody ? null : undefined;
  return saveBookmark(draft, 'edit', article, undefined, undefined, false, baseMemo, revision);
}
