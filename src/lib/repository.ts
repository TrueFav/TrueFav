import { UserError } from './user-error';
import { commitWrites, request } from './indexed-db';
import { markFirstSave } from './onboarding-store';
import { scanRecords } from './record-scan';
import { uiText } from './i18n';
import type { Annotations, Bookmark, BookmarkDraft, CapturedPost, Favorite, Post, Reviewable } from './types';
import { bookmarkId, createBookmark } from './bookmark';
import { SavedLinkError } from './saved-link';
import { otherSavedLink, prepareSavedLink } from './saved-link-index';
import { libraryDatabase as db } from './profile-context';
import { createNote, isNoteUrl, type NoteInput } from './note';
import { bindBeforeRename, bindMemoLinks } from './note-link-store';
import { useRevisionLinks, type MemoRevision } from './memo-revisions';
import { prepareArticle } from './article-search';
import type { ArticleText } from './article';
import { withDomainTag } from './domain-tags';
import { checkedBatchTags, type TagChange } from './batch-tags';
import { normalizePageImage, pageImageTarget } from './page-image';
import type { PageDetails } from './page-details';
import { youtubeUrls } from './youtube';
import { mergeBookmark, rememberCoverChoice, sameBookmarkContent, type BookmarkMode } from './bookmark-merge';
import { revisitCard, withBookmarkDetails, type DetailUpdate } from './revisit-card';
import {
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
import { libraryRow } from './attachment-summary';
import { indexFileCard } from './local-file-index';
import { domainTagsEnabled, notify } from './repository-state';
import { nextDate, validatedRecord } from './library-record';
import { articleVersionKey, changeArticle, supportsArticle, type ArticleVersion } from './article-store';
import { memoBase } from './sync-merge';
import { queueEdit, saveLocalChange, type PendingChange } from './sync-queue';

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

export {
  isAutomaticOutput,
  loadLocalFile,
  loadFileCache,
  setFileCache,
  clearFileCache,
  discardLegacyFile,
  findFileByDigest,
  loadAttachments,
} from './repository-files';
export { existingMigrationKeys, addMigrationCards, importPost } from './repository-import';
export {
  resolveMemoConflict,
  unchangedRemoteIds,
  insertMissingRemote,
  seedProfile,
  mergeRemote,
} from './repository-merge';
export { getCaptureActions, setCaptureActions, getSettings, updateSettings } from './repository-settings';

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

export async function listPosts(): Promise<Favorite[]> {
  return (await listRecords()).filter((p) => !p.deletedAt && !p.trashedAt);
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
  await commitWrites(tx, async () => {
    if (!prior) await markFirstSave(tx);
    await saveLocalChange(tx, result, before);
  });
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
    if (!prior) await markFirstSave(tx);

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
    if (!old) await markFirstSave(tx);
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
    if (!old) await markFirstSave(tx);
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
