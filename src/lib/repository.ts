import { UserError } from './user-error';
import { commitWrites, request } from './indexed-db';
import { scanRecords } from './record-scan';
import { webext } from './extension';
import { uiText } from './i18n';
import type {
  Annotations,
  Bookmark,
  BookmarkDraft,
  CapturedPost,
  Favorite,
  LocalFileInfo,
  Post,
  Reviewable,
  Settings,
} from './types';
import { bookmarkId, createBookmark } from './bookmark';
import { SavedLinkError, savedLinkKey } from './saved-link';
import { indexSavedLink, otherSavedLink, prepareSavedLink } from './saved-link-index';
import { inProfile, libraryDatabase as db } from './profile-context';
import { createNote, isNoteUrl, type NoteInput } from './note';
import { readNoteLinks } from './note-bindings';
import { readDaily } from './daily-fields';
import { bindBeforeRename, bindMemoLinks } from './note-link-store';
import { memoRevisionPrefix, rememberMemo, useRevisionLinks, type MemoRevision } from './memo-revisions';
import { readingCopyKey } from './reading-copy';
import { deleteDraft } from './memo-drafts';
import { prepareArticle } from './article-search';
import type { ArticleText } from './article';
import { DEFAULT_SETTINGS } from './types';
import { withDomainTag } from './domain-tags';
import { checkedBatchTags, type TagChange } from './batch-tags';
import { normalizePageImage, pageImageTarget } from './page-image';
import type { PageDetails } from './page-details';
import { youtubeUrls } from './youtube';
import { mergeBookmark, rememberCoverChoice, sameBookmarkContent, type BookmarkMode } from './bookmark-merge';
import { revisitCard, withBookmarkDetails, type DetailUpdate } from './revisit-card';
import {
  actionSettingsKey,
  captureActions,
  type CaptureService,
  socialLink,
  socialOrigins,
  socialSource,
  youtubeVideoId,
  type SocialAction,
  type SocialSource,
} from './social';
import {
  canKeepPageImage,
  normalizeAuthorName,
  normalizeAvatarOverride,
  normalizeBookmark,
  normalizeCapture,
  normalizeMemo,
  normalizeNoteFields,
  normalizeTags,
  normalizeYoutubeChannel,
} from './validation';
import { editPostText } from './text-links';
import { postAuthor, postText } from './post-details';
import { normalizeAttachments, type Attachments } from './attachments';
import { attachmentSummary, libraryRow } from './attachment-summary';
import { localFileSource, sameFileInfo, type StoredLocalFile } from './local-files';
import { cacheTarget, prepareFileCache, type FileCache } from './file-cache';
import {
  dropFileCache,
  getFileCache,
  indexFileCard,
  localFileKey,
  matchingFile,
  putFileCache,
} from './local-file-index';
import { backupState } from './recovery-store';
import type { ExportRecord } from './mcp-export';
import { domainTagsEnabled, getMeta, notify, setMeta } from './repository-state';
import { localFileUrl, mergedDate, nextDate, preferRemote, validatedRecord } from './library-record';
import {
  articleVersionKey,
  changeArticle,
  supportsArticle,
  undoExpiredArticle,
  type ArticleVersion,
} from './article-store';
import {
  canMergeMemos,
  comparePendingMemo,
  memoBase,
  mergedMemo,
  retainBookmarkChoices,
  type MemoBase,
  type PendingMemoConflict,
} from './sync-merge';
import { queueEdit, saveLocalChange, type PendingChange } from './sync-queue';

import { applyRemoteRemoval } from './trash-store';

export {
  undoMigration,
  updateTrash,
  removePosts,
  expiredInTrash,
  TRASH_TTL,
  type TrashAction,
} from './trash-store';
export { commitMcpRequest, mcpHistory, undoMcpChanges, type McpChange } from './mcp-changes';
export {
  cardPinPrefix,
  listCardPins,
  setCardPin,
  type MemoDraft,
  type DraftTarget,
  readMemoDraft,
  changeMemoDraft,
  searchRanking,
  setSearchRanking,
  recordSearchChoice,
} from './card-local';

// 画面・連携機能から使う入口を保つ。取引の一部だけを担う内部関数は公開しない。
export { getMeta, handoffTransaction, metaTransaction, setMeta, subscribe } from './repository-state';
export { preferRemote, validatedRecord } from './library-record';
export { readBackupBatch, restoreBatch, type BackupProjection, type RestoreEntry } from './backup-store';
export {
  articleChangeStamp,
  articleSnapshot,
  clearArticleIndex,
  commitArticleSync,
  listArticleIndexes,
  listRevisitSites,
  notifyArticleChanges,
  readArticleBodies,
  readArticleForSync,
  replaceOnRevisit,
  revisitTarget,
  setRevisitSite,
  supportsArticle,
  type ArticleVersion,
} from './article-store';
export type { PendingMemoConflict } from './sync-merge';
export {
  CARD_VERSIONS_KEY,
  LAST_SYNC_KEY,
  batchRechecks,
  commitSyncResult,
  countPending,
  finishRechecks,
  listPending,
  markAllPending,
  markBatchSynced,
  markSynced,
  pendingIds,
  pendingKind,
  readRecheck,
  rememberOutgoingMemos,
  type PendingKind,
} from './sync-queue';

export async function listRecords(): Promise<Favorite[]> {
  const d = await db();
  return request(d.transaction('posts').objectStore('posts').getAll());
}

export async function listLibraryRecords(): Promise<Favorite[]> {
  const store = (await db()).transaction('posts').objectStore('posts');
  const rows: Favorite[] = [];
  await scanRecords(store, (post) => rows.push(libraryRow(post)));
  return rows;
}

// 新しいタブ用には固定したIDだけを読む。メモ、画像などの実データを応答に含めない。
export async function readPinnedLinks(ids: readonly string[]) {
  const store = (await db()).transaction('posts').objectStore('posts');
  const items = await Promise.all(ids.map((id) => request<Favorite | undefined>(store.get(id))));
  return items.flatMap((item) => {
    if (!item || item.deletedAt || item.trashedAt || item.purged || (item.kind === 'bookmark' && item.file))
      return [];
    return [{ url: item.url, title: (item.kind === 'post' ? item.author.name : item.title).slice(0, 180) }];
  });
}

export async function listLibraryPosts() {
  return (await listLibraryRecords()).filter((p) => !p.deletedAt && !p.trashedAt);
}

// 引き継ぎの案内に必要な情報だけを一度の走査で集め、画像や一覧を保持しない。
export async function handoffSummary() {
  const store = (await db()).transaction('posts').objectStore('posts');
  let count = 0;
  let hasImageNotes = false;
  await scanRecords(store, (post) => {
    if (post.deletedAt || post.trashedAt) return;
    count++;
    if (post.attachments?.images.length && isNoteUrl(post.url)) hasImageNotes = true;
  });
  return { count, hasImageNotes };
}

// 初回出力前の空ファイルは内容で判別できない。同名の別ファイルは許可する。
export async function isAutomaticOutput(handle: FileSystemFileHandle) {
  const target = await getMeta<ExportRecord>('truefav-mcp-export');
  if (target?.handle && (await handle.isSameEntry(target.handle))) return true;
  if (target?.inbox && (await handle.isSameEntry(target.inbox.handle))) return true;
  if (!/^truefav-[a-f0-9-]{36}\.(?:jsonl|tfbackup)$/i.test(handle.name)) return false;

  const { folder, mirrors } = await backupState();
  if (!folder || !mirrors.some((slot) => slot.name === handle.name)) return false;
  const path = await folder.resolve(handle);
  return path?.length === 1 && path[0] === handle.name;
}

// タグやメモの編集は許容し、削除・ゴミ箱への移動・ファイルの変更だけを検出する。
async function currentFileInfo(tx: IDBTransaction, post: Bookmark): Promise<LocalFileInfo | undefined> {
  if (!post.file || post.trashedAt || post.deletedAt) return;
  const saved = await request<Favorite | undefined>(tx.objectStore('posts').get(post.id));
  if (
    saved?.kind === 'bookmark' &&
    !saved.deletedAt &&
    !saved.trashedAt &&
    saved.url === post.url &&
    saved.file &&
    sameFileInfo(saved.file, post.file)
  )
    return saved.file;
}

export async function loadLocalFile(post: Bookmark): Promise<Blob | FileSystemFileHandle | undefined> {
  const tx = (await db()).transaction(['posts', 'meta']);
  const info = await currentFileInfo(tx, post);
  if (!info) return;
  const stored = await request<StoredLocalFile | undefined>(
    tx.objectStore('meta').get(localFileKey(post.id)),
  );
  const source = localFileSource(stored, info);
  if (source && !(source instanceof Blob) && (await isAutomaticOutput(source))) return;
  return source;
}

// 一覧で選んだカードの版とクラウドのリンク先を端末内の記録と照合する。
async function currentFileCard(tx: IDBTransaction, post: Bookmark) {
  if (post.deletedAt || post.trashedAt) return;
  const saved = await request<Favorite | undefined>(tx.objectStore('posts').get(post.id));
  if (saved?.kind !== 'bookmark' || saved.deletedAt || saved.trashedAt) return;
  if (
    saved.updatedAt !== post.updatedAt ||
    saved.url !== post.url ||
    saved.fileCloudUrl !== post.fileCloudUrl
  )
    return;
  if (saved.file ? !post.file || !sameFileInfo(saved.file, post.file) : post.file) return;
  const target = cacheTarget(saved);
  if (target) return { saved, target };
}

export async function loadFileCache(post: Bookmark): Promise<FileCache | undefined> {
  const tx = (await db()).transaction(['posts', 'meta']);
  const current = await currentFileCard(tx, post);
  if (current) return getFileCache(tx, current.saved);
}

// カードの更新日時や同期待ちの一覧は変えず、端末内の記録だけを更新する。
async function changeFileData(
  post: Bookmark,
  change: (tx: IDBTransaction, saved: Bookmark, target: string) => void | Promise<void>,
) {
  const tx = (await db()).transaction(['posts', 'meta'], 'readwrite');
  await commitWrites(tx, async () => {
    const current = await currentFileCard(tx, post);
    if (!current)
      throw new UserError(
        uiText(
          '確認中に記録が変更されました。開き直してください。',
          'The item changed during review. Reopen it to try again.',
        ),
      );
    await change(tx, current.saved, current.target);
  });
  notify();
}

export async function setFileCache(post: Bookmark, cache: FileCache): Promise<void> {
  // 画像の再生成は書き込みトランザクションを始める前に終える。
  const clean = await prepareFileCache(cache);
  await changeFileData(post, (tx, saved, target) => {
    const file = saved.file;
    if (
      file &&
      (file.size !== clean.size || (file.sha256 ? file.sha256 !== clean.sha256 : file.name !== clean.name))
    )
      throw new UserError(
        uiText(
          '選んだファイルが保存時のものと一致しません。',
          'The selected file does not match the saved file.',
        ),
      );
    putFileCache(tx, saved, target, clean);
  });
}

export function clearFileCache(post: Bookmark): Promise<void> {
  return changeFileData(post, (tx, saved) => dropFileCache(tx, saved.id));
}

// 旧版のコピーや読み取り権限を手放すのは、リンクを確認し利用者が同意したときだけ。
export function discardLegacyFile(post: Bookmark): Promise<void> {
  return changeFileData(post, async (tx, saved) => {
    if (!saved.file || !saved.fileCloudUrl)
      throw new UserError(uiText('ファイル情報が正しくありません。', 'Invalid file details.'));
    const meta = tx.objectStore('meta');
    const key = localFileKey(saved.id);
    const stored = await request<StoredLocalFile | undefined>(meta.get(key));
    if (!localFileSource(stored, saved.file))
      throw new UserError(uiText('ファイル情報が正しくありません。', 'Invalid file details.'));
    meta.delete(key);
  });
}

export async function findFileByDigest(sha256: string): Promise<Bookmark | undefined> {
  if (typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256)) return;
  const tx = (await db()).transaction(['posts', 'meta'], 'readwrite');
  let match: Bookmark | undefined;
  await commitWrites(tx, async () => {
    match = await matchingFile(tx, sha256);
  });
  return match;
}

// 表示中のカードと版がずれた画像は、古い編集画面に渡さない。
export async function loadAttachments(post: Favorite): Promise<Attachments> {
  if (post.attachments) return post.attachments;

  const summary = attachmentSummary(post);
  if (summary) {
    const store = (await db()).transaction('posts').objectStore('posts');
    const saved = await request<Favorite | undefined>(store.get(post.id));
    if (saved?.attachments && saved.updatedAt === post.updatedAt && !saved.trashedAt && !saved.deletedAt) {
      const current = attachmentSummary(saved);
      if (
        current?.count === summary.count &&
        current.cover === summary.cover &&
        current.bytes === summary.bytes
      )
        return saved.attachments;
    }
  }

  throw new UserError(
    uiText(
      '確認中に記録が変更されました。開き直してください。',
      'The item changed during review. Reopen it to try again.',
    ),
  );
}

export async function listPosts(): Promise<Favorite[]> {
  return (await listRecords()).filter((p) => !p.deletedAt && !p.trashedAt);
}

// 移行元のリンクは表記の違いも照合する。単独メモは従来どおりIDだけで判定する。
// ゴミ箱と削除記録もIDの照合に含める。添付画像はメモリに保持しない。
export async function existingMigrationKeys(links: boolean, posts?: IDBObjectStore) {
  const store = posts ?? (await db()).transaction('posts').objectStore('posts');
  if (!links) return new Set(await request(store.getAllKeys()));
  const keys = new Set<string>();
  await scanRecords(store, (post) => {
    keys.add(post.id);
    if (post.deletedAt || isNoteUrl(post.url)) return;
    const key = savedLinkKey(post.url);
    if (key) keys.add(key);
  });
  return keys;
}

// プレビュー中に別タブや同期から届いたカードは、取り消し対象にも含めない。
// 書き込みと再照合を同じトランザクションにまとめて、確定した新規分だけを返す。
export async function addMigrationCards(cards: Bookmark[], links: boolean, progress: (n: number) => void) {
  const tx = (await db()).transaction(['posts', 'pending', 'meta'], 'readwrite');
  const posts = tx.objectStore('posts');
  const added: Bookmark[] = [];
  await commitWrites(tx, async () => {
    const keys = await existingMigrationKeys(links, posts);
    for (let start = 0; start < cards.length; start += 64) {
      const chunk = cards.slice(start, start + 64);
      for (const card of chunk) {
        const key = links && savedLinkKey(card.url);
        if (keys.has(card.id) || (key && keys.has(key))) continue;
        keys.add(card.id);
        if (key) keys.add(key);
        saveLocalChange(tx, card);
        indexFileCard(tx, card);
        added.push(card);
      }
      // 大きな取り込みで全件分の書き込み要求を同時に保持しない。
      await request(posts.getKey(chunk[0].id));
      progress(start + chunk.length);
    }
  });
  return added;
}

// 本文とリンクの位置は一組。再取得で手編集や前回の全文が失われないようにする。
function preservePostText(captured: CapturedPost, old: Post) {
  const hasLongerText = old.text.length > captured.text.length;
  const hasLinkPositions = old.text === captured.text && old.textLinks && !captured.textLinks;
  if (!old.textEdited && !hasLongerText && !hasLinkPositions) return;

  captured.text = old.text;
  if (old.textLinks) captured.textLinks = old.textLinks;
  else delete captured.textLinks;
  if (old.textEdited || old.links.length) captured.links = old.links;
}

function mergePostCapture(captured: CapturedPost, prior?: Post): Post {
  // 完全削除後の再保存では、削除前の内容を引き継がずに更新日時だけを進める。
  const old = prior?.deletedAt ? undefined : prior;
  if (old?.trashedAt) throw new SavedLinkError(old);

  captured.postedAt ??= old?.postedAt ?? null;
  if (old) preservePostText(captured, old);

  const result: Post = {
    ...captured,
    tags: old?.tags ?? captured.tags ?? [],
    savedAt: old?.savedAt ?? nextDate(),
    updatedAt: nextDate(prior?.updatedAt),
    media: captured.media.length ? captured.media : (old?.media ?? []),
    links: captured.links.length ? captured.links : (old?.links ?? []),
  };

  // 再取得した投稿には、端末で付けたメモや画像が含まれない。
  if (old?.memo) result.memo = old.memo;
  if (old?.noteLinks) result.noteLinks = old.noteLinks;
  if (old?.daily) result.daily = old.daily;
  if (old?.attachments) result.attachments = old.attachments;
  if (old?.authorOverride !== undefined) result.authorOverride = old.authorOverride;
  if (old?.avatarOverride) result.avatarOverride = old.avatarOverride;
  if (old?.textEdited) result.textEdited = true;

  return result;
}

export async function savePost(input: CapturedPost, preview = false): Promise<Reviewable<Post>> {
  const captured = normalizeCapture(input);
  const link = await prepareSavedLink(captured.url);
  const tx = (await db()).transaction(['posts', 'pending', 'meta'], preview ? 'readonly' : 'readwrite');
  const prior = await request<Post | undefined>(tx.objectStore('posts').get(captured.id));

  if (!prior || prior.deletedAt) {
    const duplicate = await otherSavedLink(tx, captured.id, link);
    if (duplicate) throw new SavedLinkError(duplicate);
    if (await domainTagsEnabled(tx)) captured.tags = withDomainTag(captured.url, captured.tags ?? []);
  }

  const result = mergePostCapture(captured, prior);

  // 確認画面に渡すのは下書き。保存時に元の版と照合できるようにしておく。
  if (preview)
    return {
      ...result,
      review: {
        base: prior?.updatedAt ?? null,
        action: captured.source === 'like' || captured.source === 'bookmark' ? captured.source : undefined,
      },
    };

  const before = prior && !prior.deletedAt ? memoBase(prior) : undefined;
  await commitWrites(tx, () => saveLocalChange(tx, result, before));
  notify();
  return result;
}

// URLごとに別のIDがある。開いているURL、標準URL、Shortsとライブの順で照合する。
// 一覧や添付画像を毎回読み込まず、候補のハッシュは書き込み開始前に計算する。
async function youtubeKeys(page: Bookmark, pageUrl?: string) {
  const origin = socialOrigins.youtube;
  if (!page.url.startsWith(origin + '/watch?') || socialLink(origin, page.url) !== page.url) return;
  const id = youtubeVideoId(page.url);
  if (!id) return;
  const urls = new Set<string>();
  if (pageUrl && socialLink(origin, pageUrl) === page.url) urls.add(pageUrl);
  for (const url of youtubeUrls(id)) urls.add(url);
  return Promise.all([...urls].map((url) => (url === page.url ? page.id : bookmarkId(url))));
}

async function youtubeBookmark(store: IDBObjectStore, keys: string[], canonicalId: string) {
  const cards = await Promise.all(keys.map((id) => request<Bookmark | undefined>(store.get(id))));
  // ほかの形式でゴミ箱にある場合も、新規カードで復活させない。
  return (
    cards.find((p) => p && !p.deletedAt && !p.trashedAt) ??
    cards.find((p) => p?.trashedAt) ??
    cards.find((p) => p?.id === canonicalId)
  );
}

export async function reviewYoutubeChannel(video: BookmarkDraft, pageUrl: string) {
  return saveBookmark(video, 'youtube-channel', undefined, undefined, { network: 'youtube', pageUrl });
}

async function savedBookmarks(urls: readonly string[]) {
  const keys = [...new Set(urls)].filter((url) => !isNoteUrl(url));
  const ids = await Promise.all(keys.map(bookmarkId));
  const posts = (await db()).transaction('posts').objectStore('posts');
  const rows = await Promise.all(ids.map((id) => request<Favorite | undefined>(posts.get(id))));
  return rows.filter(
    (p, i): p is Bookmark => p?.kind === 'bookmark' && p.url === keys[i] && !p.deletedAt && !p.trashedAt,
  );
}

// 保存済みの複数のURLで取得結果を共用し、取得中に編集・削除されたカードは更新しない。
export async function fillSavedDetails<T>({ urls, needs, read, apply, signal }: DetailUpdate<T>) {
  if (signal?.aborted) return;

  const targets = (await savedBookmarks(urls)).filter((page) => needs(revisitCard(page)));
  if (!targets.length || signal?.aborted) return;

  // 補完するカードがあるときだけ、開いているページから情報を取得する。
  const value = await read();
  if (value === undefined || signal?.aborted) return;

  const tx = (await db()).transaction(['posts', 'pending'], 'readwrite');
  const store = tx.objectStore('posts');
  let changed = false;

  await commitWrites(tx, async () => {
    for (const target of targets) {
      const page = await request<Bookmark | undefined>(store.get(target.id));
      if (signal?.aborted || !page || page.deletedAt || page.trashedAt || page.updatedAt !== target.updatedAt)
        continue;

      const current = revisitCard(page);
      if (!needs(current)) continue;
      const details = apply(current, value);
      if (!details) continue;
      const updated = withBookmarkDetails(page, details);
      if (!updated) continue;
      updated.updatedAt = nextDate(page.updatedAt);
      await saveLocalChange(tx, updated, memoBase(page));
      changed = true;
    }
  });

  if (changed) notify();
}

export class MemoConflictError extends UserError {
  readonly currentMemo: string;

  constructor(currentMemo: string) {
    super(
      uiText(
        '編集中にメモが変更されました。最新のメモを確認してください。',
        'The note changed while you were editing. Check the latest note.',
      ),
    );
    this.name = 'MemoConflictError';
    this.currentMemo = currentMemo;
  }
}

// 保存と同じトランザクションで、編集開始時のメモだけを照合する。
// タグなど別の項目の更新は妨げない。開始時に空欄なら ''、比較しない呼び出しでは undefined。
function memoForEdit(current: string | undefined, input: string | undefined, baseMemo?: string) {
  if (input === undefined) return current;
  const draft = normalizeMemo(input);
  if (baseMemo === undefined || draft === current) return draft;

  const original = normalizeMemo(baseMemo);
  if (draft === original) return current;
  if (current !== original) throw new MemoConflictError(current ?? '');
  return draft;
}

export async function saveBookmark(
  input: BookmarkDraft,
  mode: BookmarkMode = 'capture',
  article?: ArticleText | null,
  action?: SocialAction,
  source?: Pick<SocialSource, 'network' | 'author'> & { pageUrl?: string },
  preview = false,
  baseMemo?: string,
  revision?: MemoRevision,
): Promise<Reviewable<Bookmark>> {
  // URLと本文のハッシュ計算は、書き込みトランザクションを開く前に済ませる。
  // マイタグは手動の新規登録だけで受け取り、ページから取得した情報では指定させない。
  const draft = { ...input };
  if (mode !== 'new') delete draft.tags;
  // 編集時は保存済みのファイル情報を使って、後で副リンクを検証する。
  if (mode === 'edit') delete draft.fileCloudUrl;
  const page = await createBookmark(draft, mode === 'edit');
  // 右クリックの候補は即時保存の設定にかかわらず、確定操作まで読み取り専用。
  if (mode === 'youtube-channel') preview = true;
  const prepared =
    !preview && article?.text && supportsArticle(page) ? await prepareArticle(page.id, article) : undefined;

  const keys =
    (mode === 'capture' && action) || mode === 'youtube-channel' || mode === 'append-description'
      ? await youtubeKeys(page, source?.pageUrl)
      : undefined;
  const link = mode === 'edit' ? undefined : await prepareSavedLink(page.url);
  const tx = (await db()).transaction(['posts', 'pending', 'meta'], preview ? 'readonly' : 'readwrite');
  const store = tx.objectStore('posts');
  const prior = keys
    ? await youtubeBookmark(store, keys, page.id)
    : await request<Bookmark | undefined>(store.get(page.id));

  if (prior?.trashedAt) throw new SavedLinkError(prior);

  // 完全削除したURLは新規保存できる。古い削除記録の日時は、最後に版を進めるときに使う。
  const old = prior?.deletedAt ? undefined : prior;
  if (!old && link) {
    const duplicate = await otherSavedLink(tx, page.id, link);
    if (duplicate) throw new SavedLinkError(duplicate);
  }
  if (old) {
    // 投稿者の登録だけなら既存のタイトルや本文を取得し直さない。
    if (mode === 'youtube-channel') return { ...old, review: { base: old.updatedAt } };
    if (keys) {
      page.id = old.id;
      page.url = old.url;
    }
    // 「あとで見る」は別表記のURLや投稿の重複と同じく、元のカードの指定だけを変える。
    if (mode === 'new' || mode === 'later') throw new SavedLinkError(old);

    mergeBookmark(page, old, input, mode);
    if (old.noteLinks) page.noteLinks = old.noteLinks;
    if (mode === 'edit' && baseMemo !== undefined) {
      const memo = memoForEdit(old.memo, input.memo, baseMemo);
      if (memo) page.memo = memo;
      else delete page.memo;
    }

    if (mode === 'append-description' && old.text && page.text !== old.text && page.text.length > 100_000) {
      throw new UserError(
        uiText(
          '動画の説明が10万文字を超えます。',
          'Video descriptions can contain up to 100,000 characters.',
        ),
      );
    }
  } else if (mode === 'edit') {
    throw new UserError(uiText('ブックマークが見つかりません。', 'Bookmark not found.'));
  } else if (await domainTagsEnabled(tx)) {
    page.tags = withDomainTag(page.url, page.tags);
  }

  if (action) {
    page.social = socialSource(page.url, [...(page.social?.actions ?? []), action], {
      network: keys ? 'youtube' : (source?.network ?? page.social?.network),
      author: source?.author ?? page.social?.author,
    });
  }

  if (mode === 'later') page.daily = { later: true };
  if (page.pageImage !== undefined && !canKeepPageImage(page)) delete page.pageImage;
  // 確認が済むまでは記事本文もカードも書き込まない。
  if (preview) return { ...page, review: { base: prior?.updatedAt ?? null, action } };

  // null は本文の削除、undefined は変更なし。本文だけの変更ではカードを再送しない。
  const changeBody = prepared !== undefined || article === null;
  const unchanged = old && sameBookmarkContent(page, old) ? old : undefined;
  if (unchanged && !changeBody) return unchanged;

  await commitWrites(tx, async () => {
    if (changeBody) await changeArticle(tx, page.id, prepared);
    if (unchanged) return;

    page.updatedAt = nextDate(prior?.updatedAt);
    if (page.memo !== old?.memo) {
      if (mode === 'edit') useRevisionLinks(page, revision);
      await bindMemoLinks(tx, page);
    }
    await saveLocalChange(tx, page, old && memoBase(old));
    indexFileCard(tx, page, prior);
  });

  notify();
  return unchanged ?? page;
}

// 独立メモは外部ページの再取得・同じURLとの統合を行わない。編集した版を
// 保存直前に照合し、他のタブや同期で変わったメモやタグを上書きしない。
export async function saveNote(
  input: NoteInput & { attachments?: Attachments },
  current?: Bookmark,
  revision?: MemoRevision,
): Promise<Bookmark> {
  // 内部キーのハッシュ計算だけは、トランザクションが始まる前に終えておく。
  const images = normalizeAttachments(input.attachments);
  const target = current ?? (await createNote(input));
  const tx = (await db()).transaction(['posts', 'pending', 'meta'], 'readwrite');
  const old = await request<Favorite | undefined>(tx.objectStore('posts').get(target.id));
  let saved = target;
  if (current) {
    if (
      !old ||
      old.kind !== 'bookmark' ||
      !isNoteUrl(old.url) ||
      old.url !== current.url ||
      old.trashedAt ||
      old.deletedAt ||
      old.updatedAt !== current.updatedAt
    ) {
      throw new UserError(
        uiText(
          '確認中に記録が変更されました。開き直してください。',
          'The item changed during review. Reopen it to try again.',
        ),
      );
    }
    const fields = normalizeNoteFields({ title: input.title ?? old.title, memo: input.memo });
    const tags = normalizeTags(input.tags ?? old.tags);
    if (
      old.memo === fields.memo &&
      old.title === fields.title &&
      JSON.stringify(old.tags) === JSON.stringify(tags) &&
      (input.attachments === undefined || JSON.stringify(old.attachments) === JSON.stringify(images))
    )
      return old;
    saved = { ...old, ...fields, tags, updatedAt: nextDate(old.updatedAt) };
    if (saved.memo !== old.memo) useRevisionLinks(saved, revision);
  } else if (old) {
    throw new UserError(uiText('保存できませんでした。', 'Couldn’t save.'));
  }
  if (input.attachments !== undefined) {
    if (images) saved.attachments = images;
    else delete saved.attachments;
  }

  let edits = new Map<string, { previous: string | null; item: Favorite }>();
  await commitWrites(tx, async () => {
    // 無題に初めて題名を付けるときは、旧題で結び直す参照がないため全件を走査しない。
    if (old?.kind === 'bookmark' && old.title && old.title !== saved.title) {
      edits = await bindBeforeRename(tx, old, saved);
    } else if (saved.memo !== old?.memo) await bindMemoLinks(tx, saved);
    await saveLocalChange(tx, saved, old && memoBase(old));
  });
  // この画面では、いま保存したメモを直接反映できる。別タブは従来どおり読み直す。
  edits.set(saved.id, { previous: old?.updatedAt ?? null, item: libraryRow(saved) });
  notify(edits);
  return saved;
}

export async function addDomainTags(): Promise<number> {
  const tx = (await db()).transaction(['posts', 'pending'], 'readwrite');
  const store = tx.objectStore('posts');
  const edits: PendingChange[] = [];

  await commitWrites(tx, async () => {
    await scanRecords(store, (item) => {
      if (item.deletedAt || item.trashedAt) return;
      const tags = withDomainTag(item.url, item.tags);
      if (tags === item.tags) return;

      const before = memoBase(item);
      item.tags = tags;
      item.updatedAt = nextDate(item.updatedAt);
      store.put(item);
      edits.push({ id: item.id, updatedAt: item.updatedAt, memoBase: before });
    });
    // scanRecords のコールバックは同期的。画像を含むカードは持ち越さず、同期待ちの版だけ処理する。
    await Promise.all(edits.map((edit) => queueEdit(tx, edit)));
  });

  if (edits.length) notify();
  return edits.length;
}

export function updateMemo(id: string, memo: string, baseMemo?: string, revision?: MemoRevision) {
  return updateAnnotations(id, { memo }, undefined, baseMemo, revision);
}

function applyAnnotations(item: Favorite, changes: Annotations, baseMemo?: string): boolean {
  if (isNoteUrl(item.url)) {
    if (Object.keys(changes).some((key) => key !== 'memo' && key !== 'tags'))
      throw new UserError(uiText('メモの形式が正しくありません。', 'Invalid note format.'));
    if (changes.memo !== undefined) normalizeNoteFields(changes);
  }
  if (changes.memo !== undefined && typeof changes.memo !== 'string')
    throw new UserError(uiText('メモの形式が正しくありません。', 'Invalid note format.'));
  if (changes.text !== undefined && (typeof changes.text !== 'string' || changes.text.length > 100000))
    throw new UserError(
      uiText('本文の形式または文字数が正しくありません。', 'Invalid text length or format.'),
    );

  const author =
    changes.authorOverride === undefined ? undefined : normalizeAuthorName(changes.authorOverride);
  const avatar = normalizeAvatarOverride(changes.avatarOverride);
  const youtubeChannel = normalizeYoutubeChannel(item.url, changes.youtubeChannel);
  const memo = memoForEdit(item.memo, changes.memo, baseMemo);
  const tags = changes.tags === undefined ? undefined : normalizeTags(changes.tags);

  // 指定のない項目は残し、空欄に変更した項目だけ消す。
  const changeMemo = changes.memo !== undefined && item.memo !== memo;
  const changeTags =
    tags && (item.tags.length !== tags.length || tags.some((tag, i) => tag !== item.tags[i]));
  const changeAuthor = author !== undefined && postAuthor(item) !== author;
  const changeAvatar = changes.avatarOverride !== undefined && item.avatarOverride !== avatar;
  const changeChannel =
    youtubeChannel !== undefined && item.kind === 'bookmark' && item.youtubeChannel !== youtubeChannel;
  const text = item.kind === 'bookmark' ? changes.text?.trim() : changes.text;
  const changeText = text !== undefined && postText(item) !== text;
  const attachments = normalizeAttachments(changes.attachments);
  const changeImages =
    changes.attachments !== undefined && JSON.stringify(item.attachments) !== JSON.stringify(attachments);
  if (
    !changeMemo &&
    !changeTags &&
    !changeAuthor &&
    !changeAvatar &&
    !changeChannel &&
    !changeText &&
    !changeImages
  )
    return false;

  if (changeImages) {
    if (attachments) item.attachments = attachments;
    else delete item.attachments;
  }
  if (changeAuthor) item.authorOverride = author;
  if (changeChannel) item.youtubeChannel = youtubeChannel;
  if (changeAvatar) {
    if (avatar) item.avatarOverride = avatar;
    else delete item.avatarOverride;
  }

  if (changeText) {
    if (item.kind === 'post') editPostText(item, text);
    else item.text = text;
    item.textEdited = true;
  }

  if (changeMemo) {
    if (memo) item.memo = memo;
    else delete item.memo;
  }
  if (changeTags) item.tags = tags;
  return true;
}

// 確認画面の下書きをそのまま検証して編集内容を反映する。元サイトからの再取得や、
// 編集前のカードをいったん保存する処理は挟まない。
export async function commitReview(
  draft: Reviewable,
  changes: Annotations,
  article?: ArticleText,
): Promise<void> {
  if (!draft.review || draft.deletedAt || draft.trashedAt || isNoteUrl(draft.url))
    throw new UserError(uiText('下書きを確認できませんでした。', 'Invalid draft.'));

  const item = await validatedRecord(draft);
  const link = await prepareSavedLink(item.url);
  const reviewedImages = item.attachments;
  applyAnnotations(item, changes);
  const prepared =
    article?.text && supportsArticle(item) ? await prepareArticle(item.id, article) : undefined;

  const tx = (await db()).transaction(['posts', 'pending', 'meta'], 'readwrite');
  const store = tx.objectStore('posts');
  const old = await request<Favorite | undefined>(store.get(item.id));

  // 確認画面を開いている間に別のタブで行った編集は、下書きで上書きしない。
  if (old?.trashedAt || (old?.updatedAt ?? null) !== draft.review.base) {
    throw new UserError(
      uiText(
        '確認中に記録が変更されました。開き直してください。',
        'The item changed during review. Reopen it to try again.',
      ),
    );
  }

  if (!old || old.deletedAt) {
    const duplicate = await otherSavedLink(tx, item.id, link);
    if (duplicate) throw new SavedLinkError(duplicate);
  }
  item.updatedAt = nextDate(old?.updatedAt);
  item.savedAt = old && !old.deletedAt ? old.savedAt : item.updatedAt;
  // サイト上の確認では日付や「あとで見る」の指定は変更できない。
  if (draft.review.action) {
    if (old?.daily && !old.deletedAt) item.daily = old.daily;
    else delete item.daily;
  }

  // サイト上の確認画面には添付画像を渡さないため、ここで保存済みの画像を引き継ぐ。
  if (changes.attachments === undefined && old?.attachments) item.attachments = old.attachments;
  // 右クリックで初めて保存する場合も、下書きの表紙を外した操作を尊重する。
  if (changes.attachments !== undefined) rememberCoverChoice(item, reviewedImages ?? old?.attachments);
  if (
    item.kind === 'bookmark' &&
    canKeepPageImage(item) &&
    item.pageImage === undefined &&
    old?.kind === 'bookmark' &&
    !old.deletedAt &&
    item.url === old.url &&
    old.pageImage !== undefined
  )
    item.pageImage = old.pageImage;
  if (changes.avatarOverride === undefined && old?.avatarOverride) item.avatarOverride = old.avatarOverride;
  // 確認した変更だけを採用する。右クリックの候補や下書きの値で登録先を上書きしない。
  if (item.kind === 'bookmark' && changes.youtubeChannel === undefined) {
    if (old?.kind === 'bookmark' && !old.deletedAt && old.youtubeChannel !== undefined)
      item.youtubeChannel = old.youtubeChannel;
    else delete item.youtubeChannel;
  }
  if (item.kind === 'bookmark' && old?.kind === 'bookmark' && old.file) item.file = old.file;

  await commitWrites(tx, async () => {
    if (prepared) await changeArticle(tx, item.id, prepared);
    if (old?.noteLinks && !old.deletedAt) item.noteLinks = old.noteLinks;
    else delete item.noteLinks;
    if (item.memo !== old?.memo) await bindMemoLinks(tx, item);
    await saveLocalChange(tx, item, old && !old.deletedAt ? memoBase(old) : undefined);
    indexFileCard(tx, item, old);
  });
  notify();
}

// 送信元を確認して、最新版のうち実際に編集した項目だけを書き換える。
export async function updateAnnotations(
  id: string,
  changes: Annotations,
  allowed?: (item: Favorite) => boolean,
  baseMemo?: string,
  revision?: MemoRevision,
): Promise<void> {
  return writeAnnotations(id, changes, allowed, baseMemo, revision);
}

// カードと本文の版を同じ取引で照合する。本文だけが別の端末で削除された場合も自動復元しない。
export async function updatePageDetails(
  current: Bookmark,
  before: ArticleVersion | undefined,
  selected: PageDetails,
): Promise<boolean> {
  if (!pageImageTarget(current.url) || !supportsArticle(current)) return false;
  const { title, text, pageImage, article } = selected;
  const clean = normalizeBookmark({ url: current.url, title, text, pageImage });
  const prepared = article?.text ? await prepareArticle(current.id, article) : undefined;
  const tx = (await db()).transaction(['posts', 'pending', 'meta'], 'readwrite');
  const [row, version] = await Promise.all([
    request<Favorite | undefined>(tx.objectStore('posts').get(current.id)),
    request<ArticleVersion | undefined>(tx.objectStore('meta').get(articleVersionKey(current.id))),
  ]);
  if (
    !row ||
    !supportsArticle(row) ||
    row.trashedAt ||
    row.deletedAt ||
    row.purged ||
    row.url !== current.url ||
    row.updatedAt !== current.updatedAt ||
    before?.updatedAt !== version?.updatedAt ||
    before?.digest !== version?.digest
  )
    return false;

  // 元のカードを基に、確認した項目だけを置き換える。取得できなかった項目では消さない。
  const updated = withBookmarkDetails(row, {
    ...(title?.trim() && { title: clean.title }),
    ...(clean.text && { text: clean.text }),
    ...(clean.pageImage && canKeepPageImage(row) && { pageImage: clean.pageImage }),
  });
  if (!updated && (!prepared || prepared.digest === version?.digest)) return true;
  await commitWrites(tx, async () => {
    if (prepared) await changeArticle(tx, current.id, prepared);
    if (!updated) return;
    updated.updatedAt = nextDate(row.updatedAt);
    await saveLocalChange(tx, updated, memoBase(row));
  });
  notify();
  return true;
}

// 保存済みカードを開いた版にだけ適用する。投稿の注釈を受け取る拡張の経路では改題を許可しない。
export async function updateCardDetails(
  current: Favorite,
  changes: Pick<Annotations, 'memo' | 'tags' | 'attachments' | 'authorOverride' | 'text'> & {
    title?: string;
    pageImage?: string;
  },
  revision?: MemoRevision,
) {
  const { title, pageImage, ...annotations } = changes;
  let renamed: string | undefined;
  if (
    current.kind === 'bookmark' &&
    !isNoteUrl(current.url) &&
    title !== undefined &&
    title !== current.title
  ) {
    // 空欄時の表示名と文字数の検査もWeb版の編集と同じ。ID・URLなどは作り直さない。
    const { url, file } = current;
    renamed = (await createBookmark({ url, file, title, text: '' }, true)).title;
  }
  return writeAnnotations(
    current.id,
    annotations,
    (row) => row.updatedAt === current.updatedAt && row.url === current.url,
    current.memo ?? '',
    revision,
    renamed,
    normalizePageImage(current.url, pageImage),
  );
}

async function writeAnnotations(
  id: string,
  changes: Annotations,
  allowed?: (item: Favorite) => boolean,
  baseMemo?: string,
  revision?: MemoRevision,
  title?: string,
  pageImage?: string,
): Promise<void> {
  const tx = (await db()).transaction(['posts', 'pending', 'meta'], 'readwrite');
  const store = tx.objectStore('posts');
  const item = await request<Favorite | undefined>(store.get(id));
  if (!item || item.deletedAt || item.trashedAt || (allowed && !allowed(item))) {
    throw new UserError(uiText('保存先の投稿が見つかりません。', 'Saved post not found.'));
  }

  const before = memoBase(item);
  const previousImages = item.attachments;
  let edited = applyAnnotations(item, changes, baseMemo);
  if (item.kind === 'bookmark' && title !== undefined && title !== item.title) {
    item.title = title;
    edited = true;
  }
  if (changes.attachments !== undefined) rememberCoverChoice(item, previousImages);
  if (
    item.kind === 'bookmark' &&
    pageImage !== undefined &&
    pageImage !== item.pageImage &&
    !item.attachments &&
    canKeepPageImage(item)
  ) {
    item.pageImage = pageImage;
    edited = true;
  }
  if (!edited) return;
  const previous = item.updatedAt;
  item.updatedAt = nextDate(previous);
  await commitWrites(tx, async () => {
    if ((item.memo ?? '') !== before.memo) {
      useRevisionLinks(item, revision);
      await bindMemoLinks(tx, item);
    }
    await saveLocalChange(tx, item, before);
  });
  notify(new Map([[id, { previous, item: libraryRow(item) }]]));
}

export async function updateTags(
  ids: string[],
  tags: string[],
  mode: 'replace' | 'add' = 'replace',
): Promise<void> {
  const clean = normalizeTags(tags);
  return writeTags(new Set(ids), (item) => {
    if (!item || item.deletedAt || item.trashedAt) return;
    return mode === 'add' ? normalizeTags([...item.tags, ...clean]) : clean;
  });
}

export async function applyBatchTags(changes: ReadonlyMap<string, TagChange>) {
  if (!changes.size) return;
  // 表示した対象だけを書き込み、確認後に1件でも変更されていたら全件をロールバックする。
  return writeTags(new Set(changes.keys()), (item, id) => checkedBatchTags(item, changes.get(id)!));
}

async function writeTags(
  targets: Set<string>,
  next: (item: Favorite | undefined, id: string) => string[] | undefined,
) {
  const edits = new Map<string, { previous: string; item: Favorite }>();
  const tx = (await db()).transaction(['posts', 'pending'], 'readwrite');

  await commitWrites(tx, async () => {
    const store = tx.objectStore('posts');
    for (const id of targets) {
      const item: Favorite | undefined = await request(store.get(id));
      const tags = next(item, id);
      if (!item || !tags) continue;
      const previous = item.updatedAt;
      const before = memoBase(item);
      item.tags = tags;
      item.updatedAt = nextDate(previous);
      await saveLocalChange(tx, item, before);
      edits.set(id, { previous, item: libraryRow(item) });
    }
  });

  // 確定前の編集や、処理中に消えた項目を含む不完全な結果は使わない。
  notify(edits.size === targets.size ? edits : undefined);
}

interface MergeOptions {
  onConflict?: (conflict: PendingMemoConflict) => void;
  onUnverified?: (post: Favorite) => void;
}

// 統合や明示的な選択が済んだら、次に照合するのは今回受信した版。
// 端末にあるメモを選んだ場合も、新しい更新として相手に届ける。
function saveMergedMemo(tx: IDBTransaction, merged: Favorite, local: Favorite, remote: MemoBase) {
  tx.objectStore('posts').put(merged);
  tx.objectStore('pending').put({ id: merged.id, updatedAt: merged.updatedAt, memoBase: remote });
  indexFileCard(tx, merged, local);
  return rememberMemo(tx, merged, local);
}

export async function resolveMemoConflict(
  conflict: PendingMemoConflict,
  choice: 'local' | 'remote',
): Promise<void> {
  const tx = (await db()).transaction(['posts', 'pending', 'meta'], 'readwrite');
  const local = await request<Favorite | undefined>(tx.objectStore('posts').get(conflict.id));
  const edit = await request<PendingChange | undefined>(tx.objectStore('pending').get(conflict.id));
  if (
    !local ||
    local.deletedAt ||
    local.trashedAt ||
    local.updatedAt !== conflict.localUpdatedAt ||
    (local.memo ?? '') !== conflict.localMemo ||
    !edit?.memoBase ||
    edit.updatedAt !== local.updatedAt ||
    (choice !== 'local' && choice !== 'remote')
  ) {
    throw new UserError(
      uiText(
        '確認中に記録が変更されました。開き直してください。',
        'The item changed during review. Reopen it to try again.',
      ),
    );
  }

  // タグの解除は比較画面を開く前に反映済み。確定後の再送まで、編集中に共有していた
  // タグの比較元も維持し、保存先にさらに変更があった場合に復活させない。
  const remote: MemoBase = {
    memo: conflict.remoteMemo,
    updatedAt: conflict.remoteUpdatedAt,
    tags: edit.memoBase.tags,
  };
  const links = readNoteLinks(conflict.remoteNoteLinks, remote.memo);
  if (links) remote.noteLinks = links;
  const daily = readDaily(conflict.remoteDaily, isNoteUrl(local.url));
  if (daily) remote.daily = daily;
  if (local.kind === 'bookmark' && conflict.remoteYoutubeChannel !== undefined)
    remote.youtubeChannel = normalizeYoutubeChannel(local.url, conflict.remoteYoutubeChannel);
  if (local.kind === 'bookmark' && conflict.remotePageImage !== undefined)
    remote.pageImage = normalizePageImage(local.url, conflict.remotePageImage);
  const selected = choice === 'local' ? conflict.localMemo : conflict.remoteMemo;
  await commitWrites(tx, () => {
    const merged = mergedMemo(local, selected, local, remote, edit.memoBase, 'manual');
    return saveMergedMemo(tx, merged, local, remote);
  });
  notify();
}

// 比較結果を1回だけ反映する。通常の新旧判定を続ける場合だけ undefined を返す。
async function mergePendingMemo(
  tx: IDBTransaction,
  local: Favorite,
  remote: Favorite,
  { onConflict, onUnverified }: MergeOptions,
): Promise<boolean | undefined> {
  if (!onConflict || !canMergeMemos(local, remote)) return;
  const pending = tx.objectStore('pending');
  const edit = await request<PendingChange | undefined>(pending.get(local.id));
  if (!edit?.memoBase || edit.updatedAt !== local.updatedAt) return;

  const base = edit.memoBase;
  const decision = comparePendingMemo(local, remote, base, edit.unverifiedMemo);
  switch (decision.kind) {
    case 'compare':
      return;
    case 'keep':
      return false;
    case 'verify':
      onUnverified?.(remote);
      return false;
    case 'conflict': {
      // 共有タグの解除があれば、その保存が確定してから比較画面に新しい版を渡す。
      const { tagUpdate, conflict } = decision;
      if (tagUpdate) {
        // 比較元のメモは待ち行列に残す。タグの変更で過去の本文を履歴に加えない。
        await commitWrites(tx, () => saveLocalChange(tx, tagUpdate, memoBase(local)));
        notify();
      }
      onConflict(conflict);
      return !!tagUpdate;
    }
    case 'merge':
      await commitWrites(tx, () => saveMergedMemo(tx, decision.merged, local, decision.received));
      notify();
      return true;
  }
}

// 受信済みの一覧と同じカードに毎回1件ずつ書き込み用トランザクションを開かない。
// 端末内のカードと同期待ちのIDを同じ時点で読み、時刻だけでなく内容まで照合する。
// 編集・削除の保留中はメモの競合や期限切れの処理があるので、必ず mergeRemote に渡す。
export async function unchangedRemoteIds(remote: ReadonlyMap<string, Favorite>) {
  const same = new Set<string>();
  if (remote.size < 128) return same;
  const tx = (await db()).transaction(['posts', 'pending']);
  const posts = tx.objectStore('posts');
  const total = await request(posts.count());
  if (!total || total > remote.size * 2) return same;
  const pending = new Set(await request(tx.objectStore('pending').getAllKeys()));
  if (pending.size >= total) return same;

  await scanRecords(posts, (local) => {
    if (pending.has(local.id)) return;
    const received = remote.get(local.id);
    if (received && JSON.stringify(received) === JSON.stringify(local)) same.add(local.id);
  });

  // 一致する場合もURLとIDの検査は省かない。画像を含むカードの複製を全件保持しない。
  let batch: Promise<Favorite>[] = [];
  for (const id of same) {
    batch.push(validatedRecord(remote.get(id)!));
    if (batch.length === 32) {
      await Promise.all(batch);
      batch = [];
    }
  }
  await Promise.all(batch);
  return same;
}

// ID順に渡された一組について、画像や未送信のメモを開かずキーだけで確認する。
// 他のカードが多く範囲の末尾まで届かない場合は、必要なIDだけ調べ直す。
async function existingKeys(store: IDBObjectStore, batch: Favorite[]) {
  const range = IDBKeyRange.bound(batch[0].id, batch[batch.length - 1].id);
  const keys = await request(store.getAllKeys(range, batch.length + 1));
  if (keys.length <= batch.length) return new Set(keys);
  return new Set(await Promise.all(batch.map(({ id }) => request(store.getKey(id)))));
}

// メインの初回受信。追加だけをまとめ、手元の編集・ゴミ箱・削除記録の扱いは
// mergeRemote に任せる。呼び出し側は今回追加できたIDだけを通常の比較から除く。
export async function insertMissingRemote(records: readonly Favorite[]): Promise<Set<string>> {
  const incoming: Favorite[] = [];
  const batchSize = 256;
  // URLとIDの照合に非同期の計算があるため、書き込み開始前に検査する。
  for (let i = 0; i < records.length; i += batchSize) {
    incoming.push(...(await Promise.all(records.slice(i, i + batchSize).map(validatedRecord))));
  }
  incoming.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (incoming.some((post, i) => post.id === incoming[i - 1]?.id))
    throw new UserError(uiText('保存先のカードを確認できませんでした。', 'Couldn’t verify the saved card.'));

  const added = new Set<string>();
  const live = incoming.filter((post) => !post.deletedAt && !post.trashedAt);
  try {
    for (let i = 0; i < live.length; i += batchSize) {
      const batch = live.slice(i, i + batchSize);
      const tx = (await db()).transaction(['posts', 'pending', 'meta'], 'readwrite');
      const posts = tx.objectStore('posts');
      const inserted: string[] = [];
      await commitWrites(tx, async () => {
        // 他のタブで保存されたカードは、ここで同じトランザクション内で検出する。
        const [existing, pending] = await Promise.all([
          existingKeys(posts, batch),
          existingKeys(tx.objectStore('pending'), batch),
        ]);
        for (const post of batch) {
          if (existing.has(post.id) || pending.has(post.id)) continue;
          posts.add(post);
          indexSavedLink(tx, post);
          indexFileCard(tx, post);
          inserted.push(post.id);
        }
      });
      for (const id of inserted) added.add(id);
    }
  } finally {
    // 途中で容量不足になった場合も、確定した分の表示を一度だけ更新する。
    if (added.size) notify(undefined, true);
  }
  return added;
}

// 追加プロファイルの初回受信。検証済みのカードをまとめて保存し、
// 受信するたびに一覧全体を暗号化し直すのを避ける。削除記録は通常の処理に任せる。
export async function seedProfile(records: ReadonlyMap<string, Favorite>) {
  if (!inProfile() || !records.size) return false;
  const tx = (await db()).transaction(['posts', 'pending', 'meta'], 'readwrite');
  const posts = tx.objectStore('posts');
  // 通信中にこの端末で編集していたら競合判定を省略しない。
  if ((await request(posts.count())) || (await request(tx.objectStore('pending').count()))) return false;
  await commitWrites(tx, () => {
    for (const post of records.values()) {
      if (post.deletedAt) continue;
      posts.add(post);
      indexSavedLink(tx, post);
      indexFileCard(tx, post);
    }
  });
  notify(undefined, true);
  return true;
}

export async function mergeRemote(input: Favorite, options: MergeOptions = {}): Promise<boolean> {
  const remote = await validatedRecord(input);
  const tx = (await db()).transaction(['posts', 'pending', 'meta'], 'readwrite');
  const posts = tx.objectStore('posts');

  const local = await request<Favorite | undefined>(posts.get(remote.id));
  if (local && options.onConflict) {
    const merged = await mergePendingMemo(tx, local, remote, options);
    if (merged !== undefined) return merged;
  }
  // 長期間オフラインの端末が古いゴミ箱を掃除しても、その間に他端末で
  // 復元・再削除したカードを上書きしない。手動の完全削除は通常の日時順。
  const deletion =
    local?.deletedAt && !remote.deletedAt
      ? await request<PendingChange | undefined>(tx.objectStore('pending').get(remote.id))
      : undefined;
  const expired = deletion && deletion.updatedAt === local?.updatedAt ? deletion.expired : undefined;
  const useRemote = preferRemote(remote, local) || (expired && remote.updatedAt > expired.from);
  if (local) {
    // 手元の旧版を更新した直後は、同期先にだけ登録や解除の指定が残ることもある。
    const preferred = useRemote ? remote : local;
    const repaired = retainBookmarkChoices(preferred, useRemote ? local : remote);
    if (repaired !== preferred) {
      await commitWrites(tx, () => {
        const received = memoBase(remote);
        const merged = mergedMemo(repaired, repaired.memo ?? '', local, received);
        return saveMergedMemo(tx, merged, local, received);
      });
      notify();
      return true;
    }
  }
  if (!useRemote) return false;

  await commitWrites(tx, async () => {
    if (local && !remote.deletedAt) {
      if (local.savedAt !== remote.savedAt) {
        tx.objectStore('meta').delete(memoRevisionPrefix + remote.id);
        tx.objectStore('meta').delete(readingCopyKey(remote.id));
        deleteDraft(tx.objectStore('meta'), `card:${remote.id}`);
      } else await rememberMemo(tx, remote, local);
    }
    // 旧版でメモなどを編集するとファイル情報だけが抜ける。補ったカードは
    // 受信した版とは異なるので、端末で編集したときと同じく次の送信対象にする。
    if (
      remote.kind === 'bookmark' &&
      !remote.deletedAt &&
      !remote.file &&
      remote.url.startsWith(localFileUrl) &&
      local?.kind === 'bookmark' &&
      !local.deletedAt &&
      local.file &&
      local.url === remote.url &&
      local.updatedAt < remote.updatedAt
    ) {
      const repaired = { ...remote, file: local.file, updatedAt: mergedDate(local, remote) };
      indexFileCard(tx, repaired, local);
      saveLocalChange(tx, repaired);
      return;
    }

    if (expired?.article) await undoExpiredArticle(tx, remote.id, expired.article);
    if (remote.deletedAt || remote.trashedAt) await applyRemoteRemoval(tx, remote, local);
    posts.put(remote);
    if (!remote.deletedAt) indexSavedLink(tx, remote);
    indexFileCard(tx, remote, local);
    tx.objectStore('pending').delete(remote.id);
  });

  notify(undefined, true);
  return true;
}

// ファイルからの取り込みは追加のみ。同期時の競合判定は行わない。
export async function importPost(input: Favorite): Promise<boolean> {
  const item = await validatedRecord(input);
  const tx = (await db()).transaction(['posts', 'pending', 'meta'], 'readwrite');
  const old = await request<Favorite | undefined>(tx.objectStore('posts').get(item.id));
  if (old || item.trashedAt || item.deletedAt) return false;

  await commitWrites(tx, () => {
    saveLocalChange(tx, item);
    indexFileCard(tx, item);
  });
  notify();
  return true;
}

// 一時的にサイトの連携を切っても設定は端末に残す。カードと一緒に同期しない。
export async function getCaptureActions(service: CaptureService, origin: string) {
  return captureActions(service, await getMeta(actionSettingsKey(origin)));
}

export async function setCaptureActions(service: CaptureService, origin: string, actions: SocialAction[]) {
  const key = actionSettingsKey(origin);
  const enabled = captureActions(service, actions);
  await setMeta(key, enabled);

  if (typeof webext() !== 'undefined' && webext().storage?.local)
    await webext().storage.local.set({ [key]: enabled });
  return enabled;
}

// 画面とコンテンツスクリプトには対応済みの設定項目だけを渡す。
function applySettings(settings: Settings, partial: Partial<Settings>): Settings {
  for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[])
    if (typeof partial[k] === 'boolean') settings[k] = partial[k];
  return settings;
}

export async function getSettings(): Promise<Settings> {
  return applySettings({ ...DEFAULT_SETTINGS }, (await getMeta<Partial<Settings>>('settings')) ?? {});
}

export async function updateSettings(partial: Partial<Settings>): Promise<Settings> {
  const settings = applySettings(await getSettings(), partial);
  await setMeta('settings', settings);

  // サイト上で動く拡張機能からも設定が読めるようにする。
  if (typeof webext() !== 'undefined' && webext().storage?.local)
    await webext().storage.local.set({ 'truefav-settings': settings });

  notify();
  return settings;
}
