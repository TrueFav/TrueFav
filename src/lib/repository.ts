import { UserError } from './user-error';
import { commitWrites, request } from './indexed-db';
import { isCredentialKey, protectCredential, readCredential } from './credential-store';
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
import { linkUsage, openedLink, rankedLinks, rankingKey, rankingUpdated } from './search-ranking';
import { SavedLinkError, savedLinkKey } from './saved-link';
import { indexSavedLink, otherSavedLink, prepareSavedLink } from './saved-link-index';
import { inProfile, libraryDatabase as db } from './profile-context';
import { createNote, isNoteUrl, type NoteInput } from './note';
import { prepareArticle, type ArticleBody, type ArticleIndex, type PreparedArticle } from './article-search';
import type { ArticleText } from './article';
import { DEFAULT_SETTINGS } from './types';
import { isManualOnlyUrl, withDomainTag } from './domain-tags';
import { checkedBatchTags, type TagChange } from './batch-tags';
import { isFileService } from './file-links';
import { normalizePageImage } from './page-image';
import { isVideoPage, normalizeVideoThumbnail } from './video-thumbnail';
import {
  actionSettingsKey,
  captureActions,
  type CaptureService,
  mediaPost,
  pixivArtworkId,
  socialLink,
  socialOrigins,
  socialSource,
  youtubeVideoId,
  type SocialAction,
  type SocialSource,
} from './social';
import type { PublicPost } from './social-api';
import { normalizePixivWork, preferredPixivPreview, type PixivWork } from './pixiv';
import {
  canKeepPageImage,
  deletionMarker,
  normalizeAuthorName,
  normalizeAvatarOverride,
  normalizeCapture,
  normalizeFileCloudUrl,
  normalizeMemo,
  normalizeNoteFields,
  normalizeNicoAuthor,
  normalizePost,
  normalizeTags,
  normalizeYoutubeChannel,
  publicationDate,
  safeUrl,
} from './validation';
import { editPostText } from './text-links';
import { isSocialBookmark, postAuthor, postText } from './post-details';
import { normalizeAttachments, type Attachments } from './attachments';
import { attachmentSummary, libraryRow } from './attachment-summary';
import type { LocalEdits } from './library-edits';
import { localFileSource, sameFileInfo, type StoredLocalFile } from './local-files';
import { cacheTarget, prepareFileCache, type FileCache } from './file-cache';
import {
  dropFileCache,
  dropLocalFile,
  getFileCache,
  indexFileCard,
  localFileKey,
  matchingFile,
  putFileCache,
} from './local-file-index';
import { backupState } from './auto-backup';
import type { ExportRecord } from './mcp-export';
import type { RemotePublisher } from './mcp-remote';
import { sharingExpiresAt } from './mcp-duration';
import { canAddMcpTag, matchesMcpTag, matchesRemoteCard, memoFitsIndex } from './mcp-scope';
import { parseMcpRequest, type McpRequest, type WriteOp } from './mcp-request';

// posts はカード、pending は同期待ちの版、meta は記事本文や端末ごとの設定を持つ。
// 変更通知は同じ画面の購読者と、別タブの購読者にそれぞれ一度だけ届ける。
type Listener = (edits?: LocalEdits, received?: boolean) => void;
const listeners = new Set<Listener>();
const channel =
  typeof BroadcastChannel !== 'undefined' &&
  (typeof window !== 'undefined' || typeof webext() !== 'undefined')
    ? new BroadcastChannel('truefav-changes')
    : undefined;
// 別タブには更新があったことだけを伝え、カードやメモは送らない。
channel?.addEventListener('message', () => {
  if (!inProfile()) notifyListeners();
});

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyListeners(edits?: LocalEdits, received?: boolean) {
  for (const listener of listeners) listener(edits, received);
}

function notify(edits?: LocalEdits, received?: boolean) {
  notifyListeners(edits, received);
  if (!inProfile()) channel?.postMessage('changed');
}

// 引き継ぎ専用タブは同期を起動せず、照合と端末内の整理を同じトランザクションで行う。
export async function handoffTransaction(mode: IDBTransactionMode) {
  return (await db()).transaction(['posts', 'pending', 'meta'], mode);
}

// 同じミリ秒の連続編集や端末間の時計のずれがあっても、必ず前の版より新しくする。
const nextDate = (previous?: string) =>
  new Date(Math.max(Date.now(), previous ? Date.parse(previous) + 1 : 0)).toISOString();

// 旧版では未指定、利用者が外したときは空文字になる欄をメモとは独立して比較する。
const bookmarkChoices = ['youtubeChannel', 'pageImage'] as const;
type BookmarkChoice = (typeof bookmarkChoices)[number];

interface MemoBase extends Pick<Bookmark, BookmarkChoice> {
  memo: string;
  updatedAt: string;
  // 旧版の同期待ちデータには比較用のタグがない。
  tags?: string[];
}

interface PendingChange {
  id: string;
  updatedAt: string;
  // 起動時に照合のためだけに追加した行。端末で編集・削除した版には引き継がない。
  recheck?: true;
  memoBase?: MemoBase;
  unverifiedMemo?: MemoBase;
  // 自動削除を送る前に、ほかの端末で元のゴミ箱の版が変わっていないか確認する。
  expired?: { from: string; article?: string };
}

function memoBase(item: Favorite): MemoBase {
  const base: MemoBase = { memo: item.memo ?? '', updatedAt: item.updatedAt, tags: [...item.tags] };
  if (item.kind === 'bookmark') {
    for (const field of bookmarkChoices) if (item[field] !== undefined) base[field] = item[field];
  }
  return base;
}

// 送信前に何度編集しても、比較するのは最初の編集前のメモ。比較元は端末内にだけ残す。
async function queueEdit(tx: IDBTransaction, edit: PendingChange) {
  const pending = tx.objectStore('pending');
  const earlier = await request<PendingChange | undefined>(pending.get(edit.id));
  if (earlier?.memoBase) edit.memoBase = earlier.memoBase;
  if (earlier?.unverifiedMemo) edit.unverifiedMemo = earlier.unverifiedMemo;
  pending.put(edit);
}

// カードと同期待ちの版を同じトランザクションで更新し、片方だけ残るのを防ぐ。
function saveLocalChange(tx: IDBTransaction, item: Favorite, before?: MemoBase) {
  tx.objectStore('posts').put(item);
  const version = { id: item.id, updatedAt: item.updatedAt };
  if (before) return queueEdit(tx, { ...version, memoBase: before });
  indexSavedLink(tx, item);
  // 新規作成と完全削除には以前のメモを引き継がない。
  tx.objectStore('pending').put(version);
}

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

// 設定と集計を同じキーで管理し、オフにした後に遅れた記録で復活しないようにする。
export async function searchRanking() {
  const rows = linkUsage(await getMeta(rankingKey));
  return rows && rankedLinks(rows, Date.now());
}

export async function setSearchRanking(enabled: boolean) {
  const tx = (await db()).transaction('meta', 'readwrite');
  await commitWrites(tx, async () => {
    const meta = tx.objectStore('meta');
    if (!enabled) meta.delete(rankingKey);
    else if (!linkUsage(await request(meta.get(rankingKey)))) meta.put([], rankingKey);
  });
  rankingUpdated();
}

export async function recordSearchChoice(input: string) {
  const url = safeUrl(input);
  if (!url) return;
  const key = savedLinkKey(url);
  const ids = [await bookmarkId(url)];
  if (key?.startsWith('x:')) ids.push(key.slice(2));
  const tx = (await db()).transaction(['meta', 'posts'], 'readwrite');
  let changed = false;
  await commitWrites(tx, async () => {
    const meta = tx.objectStore('meta');
    const rows = linkUsage(await request(meta.get(rankingKey)));
    if (!rows) return;
    for (const id of ids) {
      const post = await request<Favorite | undefined>(tx.objectStore('posts').get(id));
      if (
        !post ||
        post.deletedAt ||
        post.trashedAt ||
        post.purged ||
        (post.kind === 'bookmark' && post.file) ||
        safeUrl(post.url) !== url
      )
        continue;
      meta.put(openedLink(rows, id, Date.now()), rankingKey);
      changed = true;
      break;
    }
  });
  if (changed) rankingUpdated();
}

async function dropSearchChoices(tx: IDBTransaction, ids: ReadonlySet<string>) {
  if (!ids.size) return;
  const meta = tx.objectStore('meta');
  const rows = linkUsage(await request(meta.get(rankingKey)));
  if (!rows?.length) return;
  const keep = rows.filter(({ id }) => !ids.has(id));
  if (keep.length !== rows.length) meta.put(keep, rankingKey);
}

// 引き継ぎの案内では件数だけ必要。画像やカード一覧を保持せずに数える。
export async function countLibraryPosts() {
  const store = (await db()).transaction('posts').objectStore('posts');
  let count = 0;
  await scanRecords(store, (post) => {
    if (!post.deletedAt && !post.trashedAt) count++;
  });
  return count;
}

// URL はカードの識別専用。ファイル名、パス、読み取り権限を埋め込まない。
const localFileUrl = 'https://files.truefav.invalid/';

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

// 設定の同期待ち表示には、本文・画像・IDを開かず削除の送信待ちも含める。
export async function countPending(): Promise<number> {
  const tx = (await db()).transaction('pending');
  return request(tx.objectStore('pending').count());
}

export type PendingKind = 'none' | 'recheck' | 'changes' | 'mixed';

// 診断画面を開いたときだけ、送信待ちと起動時の確認待ちを区別する。
// 変更の比較用メモを含む行があるため小分けに読み、分類以外は画面に渡さない。
export async function pendingKind(): Promise<PendingKind> {
  const store = (await db()).transaction('pending').objectStore('pending');
  let start: IDBKeyRange | undefined;
  let kind: PendingKind = 'none';
  for (;;) {
    const rows = await request<PendingChange[]>(store.getAll(start, 128));
    for (const row of rows) {
      const next =
        row.recheck === true && !row.memoBase && !row.unverifiedMemo && !row.expired ? 'recheck' : 'changes';
      if (kind !== 'none' && next !== kind) return 'mixed';
      kind = next;
    }
    if (rows.length < 128) return kind;
    start = IDBKeyRange.lowerBound(rows[rows.length - 1].id, true);
  }
}

// バックアップ状況ではゴミ箱を除き、現在の一覧にあるIDだけを照合する。画像は読み直さない。
export async function pendingIds() {
  const store = (await db()).transaction('pending').objectStore('pending');
  return new Set(await request(store.getAllKeys()));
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

export async function listPending(): Promise<Favorite[]> {
  const d = await db(),
    tx = d.transaction(['pending', 'posts']);
  const keys = await request(tx.objectStore('pending').getAllKeys());

  return (
    await Promise.all(keys.map((k) => request<Favorite | undefined>(tx.objectStore('posts').get(k))))
  ).filter((v): v is Favorite => !!v);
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
  if (old?.attachments) result.attachments = old.attachments;
  if (old?.authorOverride !== undefined) result.authorOverride = old.authorOverride;
  if (old?.avatarOverride) result.avatarOverride = old.avatarOverride;
  if (old?.textEdited) result.textEdited = true;

  return result;
}

async function domainTagsEnabled(tx: IDBTransaction) {
  const settings = await request<Settings | undefined>(tx.objectStore('meta').get('settings'));
  return settings?.domainTags !== false;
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

export async function validatedRecord(input: Favorite): Promise<Favorite> {
  const item = normalizePost(input);
  if (item.kind === 'bookmark' && !item.purged && item.id !== (await bookmarkId(item.url))) {
    throw new UserError(
      uiText('ブックマークの内容を確認できませんでした。', 'Couldn’t verify the bookmark.'),
    );
  }
  return item;
}

// 記事本文の版は独立している。タグの編集やカードの同期では本文を変更せず、
// 検索用の索引は各端末で作り直す。
const indexPrefix = 'article-index:';
const bodyPrefix = 'article-body:';
const versionPrefix = 'article-version:';
const articleChangeKey = 'truefav:article-change';
const prefixRange = (prefix: string) => IDBKeyRange.bound(prefix, prefix + '\uffff');

export interface ArticleVersion {
  id: string;
  updatedAt: string;
  digest: string | null; // オフライン時も含め、削除した本文は null で記録する。
  // confirmed は同期済みの版、base は端末で編集を始める直前の同期済みの版。
  confirmed?: { account: string; etag: string };
  base?: { account: string; etag: string };
}

function dropBody(local: IDBObjectStore, id: string) {
  local.delete(indexPrefix + id);
  local.delete(bodyPrefix + id);
}

function putBody(local: IDBObjectStore, item: PreparedArticle) {
  local.put(item.index, indexPrefix + item.index.id);
  local.put(item.body, bodyPrefix + item.index.id);
}

// 本文だけの変更はカードの送信待ちに入らない。別タブからの変更も見つけられるよう
// 一括削除・復元を含め、本文を変更したトランザクションごとに一度だけ印を更新する。
const articleChanges = new WeakSet<IDBTransaction>();
function noteArticleChange(tx: IDBTransaction) {
  if (articleChanges.has(tx)) return;
  tx.objectStore('meta').put(crypto.randomUUID(), articleChangeKey);
  articleChanges.add(tx);
}

export function articleChangeStamp() {
  return getMeta<string>(articleChangeKey);
}

async function changeArticle(tx: IDBTransaction, id: string, item?: PreparedArticle, deletedAt?: string) {
  const local = tx.objectStore('meta');
  const previous: ArticleVersion | undefined = await request(local.get(versionPrefix + id));
  const digest = item?.digest ?? null;
  if (previous?.digest === digest) return;

  const updatedAt =
    deletedAt && (!previous || previous.updatedAt < deletedAt) ? deletedAt : nextDate(previous?.updatedAt);
  if (item) putBody(local, item);
  else dropBody(local, id);

  // 未送信のまま何度編集しても、比較の基準は最後に同期した版のままにする。
  const base = previous?.confirmed ?? previous?.base;
  local.put({ id, updatedAt, digest, base } satisfies ArticleVersion, versionPrefix + id);
  noteArticleChange(tx);
  return updatedAt;
}

export async function articleSnapshot() {
  const store = (await db()).transaction('meta').objectStore('meta');
  const rows: ArticleVersion[] = await request(store.getAll(prefixRange(versionPrefix)));
  return new Map(rows.map((row) => [row.id, row]));
}

export async function readArticleForSync(id: string) {
  const store = (await db()).transaction('meta').objectStore('meta');
  const [index, body]: [ArticleIndex | undefined, ArticleBody | undefined] = await Promise.all([
    request(store.get(indexPrefix + id)),
    request(store.get(bodyPrefix + id)),
  ]);
  return index && body ? { index, body } : undefined;
}

// カードと記事本文は同じトランザクションで読む。meta には認証情報や接続先の状態、
// 端末設定も含まれるため、バックアップでは必要なキーだけを指定する。
export type BackupProjection = { project: (post: Favorite) => Favorite | undefined; articles: boolean };

export async function readBackupBatch(after?: string | IDBKeyRange, projection?: BackupProjection) {
  const limit = 32;
  const tx = (await db()).transaction(['posts', 'meta']);
  const store = tx.objectStore('meta');
  // 共有プレビューは IDBKeyRange.only で1件だけ指定。ほかのカードや記事は読み込まない。
  const range = typeof after === 'string' ? IDBKeyRange.lowerBound(after, true) : after;
  const posts: Favorite[] = await request(tx.objectStore('posts').getAll(range, limit));

  // 本文を読む前に共有対象を絞る。次の読み取り位置は絞り込み前の末尾から決める。
  const live = posts.filter((p) => !p.deletedAt && !p.trashedAt);
  const selected = projection ? live.map(projection.project).filter((p) => p !== undefined) : live;

  const entries = await Promise.all(
    selected.map(async (post) => {
      if (
        post.kind !== 'bookmark' ||
        post.url.startsWith(localFileUrl) ||
        isNoteUrl(post.url) ||
        projection?.articles === false
      )
        return { post };
      const [version, index, body]: [ArticleVersion?, ArticleIndex?, ArticleBody?] = await Promise.all([
        request(store.get(versionPrefix + post.id)),
        request(store.get(indexPrefix + post.id)),
        request(store.get(bodyPrefix + post.id)),
      ]);
      return { post, version, index, body };
    }),
  );

  return { entries, after: posts.length === limit ? posts.at(-1)!.id : undefined };
}

export function supportsArticle(page: Favorite): page is Bookmark {
  return (
    page.kind === 'bookmark' &&
    !page.url.startsWith(localFileUrl) &&
    !isNoteUrl(page.url) &&
    !isSocialBookmark(page)
  );
}

export type RestoreEntry = {
  post: Favorite;
  article?: { updatedAt: string; item: PreparedArticle | null };
};

// 読み込み側でID昇順・重複なしを確認した最大32件。既存の添付画像を読み直さずに照合する。
async function existingRestoreIds(posts: IDBObjectStore, entries: RestoreEntry[]) {
  const range = IDBKeyRange.bound(entries[0].post.id, entries.at(-1)!.post.id);
  const keys = await request(posts.getAllKeys(range, entries.length + 1));
  if (keys.length <= entries.length) return new Set(keys);

  // 移行先だけにあるカードが多いと範囲の末尾が欠ける。対象のIDだけを同じトランザクション内で照会する。
  return new Set(await Promise.all(entries.map(({ post }) => request(posts.getKey(post.id)))));
}

// 検証とハッシュ計算は呼び出し前に済ませる。既存データや他端末から届いた削除記録は
// 書き込みトランザクションの中で確認し、復元で上書きしない。
export async function restoreBatch(entries: RestoreEntry[]) {
  if (!entries.length) return { imported: 0, restored: 0, skipped: 0 };
  const tx = (await db()).transaction(['posts', 'pending', 'meta'], 'readwrite');
  const posts = tx.objectStore('posts'),
    meta = tx.objectStore('meta');
  let imported = 0,
    restored = 0,
    skipped = 0;

  await commitWrites(tx, async () => {
    const [existing, versions] = await Promise.all([
      existingRestoreIds(posts, entries),
      Promise.all(
        entries.map(({ post, article }) => article && request(meta.getKey(versionPrefix + post.id))),
      ),
    ]);
    for (const [i, { post, article }] of entries.entries()) {
      const { id } = post;
      const old = existing.has(id);
      if (post.deletedAt || post.trashedAt) {
        skipped++;
        continue;
      }

      if (!old) {
        posts.add(post);
        indexSavedLink(tx, post);
        indexFileCard(tx, post);
        tx.objectStore('pending').put({ id, updatedAt: post.updatedAt });
        imported++;
      }

      // 既存のカードにも本文だけ補える。ただし本文の削除記録があれば復活させない。
      if (article && supportsArticle(post) && (!old || article.item) && versions[i] === undefined) {
        // 既存のカードに本文を補う場合だけ、ゴミ箱や削除済みでないことを本体で確認する。
        if (old) {
          const saved: Favorite | undefined = await request(posts.get(id));
          if (!saved || saved.deletedAt || saved.trashedAt) {
            skipped++;
            continue;
          }
        }
        const { item, updatedAt } = article;
        if (item) {
          putBody(meta, item);
          restored++;
        }
        meta.put(
          { id, updatedAt, digest: item?.digest ?? null } satisfies ArticleVersion,
          versionPrefix + id,
        );
        noteArticleChange(tx);
      } else if (old) skipped++;
    }
  });

  return { imported, restored, skipped };
}

// 通信中に再取得・削除した本文を同期済みにしないよう、書き込み時に元の版を確認する。
export async function commitArticleSync(
  before: ArticleVersion | undefined,
  next: ArticleVersion,
  replacement?: PreparedArticle | null,
): Promise<boolean> {
  const tx = (await db()).transaction(['posts', 'meta'], 'readwrite');
  const local = tx.objectStore('meta');
  const current: ArticleVersion | undefined = await request(local.get(versionPrefix + next.id));
  const page: Favorite | undefined = await request(tx.objectStore('posts').get(next.id));

  if (
    current?.updatedAt !== before?.updatedAt ||
    current?.digest !== before?.digest ||
    page?.kind !== 'bookmark' ||
    page.url.startsWith(localFileUrl) ||
    isNoteUrl(page.url) ||
    (page.deletedAt && next.digest)
  ) {
    return false;
  }

  // undefined なら版の記録だけを更新し、null の場合に限り本文を消す。
  await commitWrites(tx, () => {
    if (replacement) putBody(local, replacement);
    if (replacement === null) dropBody(local, next.id);
    local.put(next, versionPrefix + next.id);
  });
  return true;
}

export function notifyArticleChanges(received = false) {
  notify(undefined, received);
}

const revisitKey = 'article-revisit-origins';

export async function listRevisitSites(): Promise<string[]> {
  return ((await getMeta<string[]>(revisitKey)) ?? []).filter(
    (site) => !isManualOnlyUrl(site) && !isFileService(site),
  );
}

export async function setRevisitSite(origin: string, enabled: boolean) {
  if (enabled && (isManualOnlyUrl(origin) || isFileService(origin))) return;

  const tx = (await db()).transaction('meta', 'readwrite');
  await commitWrites(tx, async () => {
    const store = tx.objectStore('meta');
    const sites = new Set<string>(await request(store.get(revisitKey)));
    if (enabled) sites.add(origin);
    else sites.delete(origin);

    store.put([...sites], revisitKey);
  });
  notify();
}

// 再訪したページだけを調べる。一覧全体や記事本文を毎回読み込まない。
export async function revisitTarget(url: string) {
  if (isManualOnlyUrl(url) || isFileService(url)) return;
  const origin = new URL(url).origin;
  if (!(await listRevisitSites()).includes(origin)) return;

  const id = await bookmarkId(url);
  const tx = (await db()).transaction(['posts', 'meta']);
  const store = tx.objectStore('meta');
  const [page, version, index, settings]: [Favorite?, ArticleVersion?, ArticleIndex?, Settings?] =
    await Promise.all([
      request(tx.objectStore('posts').get(id)),
      request(store.get(versionPrefix + id)),
      request(store.get(indexPrefix + id)),
      request(store.get('settings')),
    ]);

  // 本文を明示的に削除したページは、再訪しても自動取得しない。
  if (
    !page ||
    !supportsArticle(page) ||
    page.deletedAt ||
    page.trashedAt ||
    page.url !== url ||
    version?.digest === null ||
    settings?.indexArticles === false
  )
    return;
  return { id, url, origin, savedAt: page.savedAt, previous: version, length: index?.length ?? 0 };
}

export async function replaceOnRevisit(
  target: NonNullable<Awaited<ReturnType<typeof revisitTarget>>>,
  item: PreparedArticle,
) {
  // 極端に短くなった本文は、ログイン画面や読み込み途中の可能性があるので採用しない。
  if (
    item.index.id !== target.id ||
    target.previous?.digest === item.digest ||
    item.index.length < target.length * 0.6 ||
    (item.index.truncated && item.index.length < target.length)
  )
    return false;

  // 取得中に他のタブで編集や自動更新の停止があれば、そちらを優先する。
  const tx = (await db()).transaction(['posts', 'meta'], 'readwrite');
  const store = tx.objectStore('meta');
  const [page, current, sites, settings]: [Favorite?, ArticleVersion?, string[]?, Settings?] =
    await Promise.all([
      request(tx.objectStore('posts').get(target.id)),
      request(store.get(versionPrefix + target.id)),
      request(store.get(revisitKey)),
      request(store.get('settings')),
    ]);
  if (
    page?.kind !== 'bookmark' ||
    page.deletedAt ||
    page.trashedAt ||
    page.savedAt !== target.savedAt ||
    current?.updatedAt !== target.previous?.updatedAt ||
    current?.digest !== target.previous?.digest ||
    settings?.indexArticles === false ||
    !sites?.includes(target.origin)
  ) {
    return false;
  }

  await commitWrites(tx, async () => {
    await changeArticle(tx, target.id, item);
  });
  notify();
  return true;
}

export async function listArticleIndexes(): Promise<Map<string, ArticleIndex>> {
  const d = await db();
  const rows: ArticleIndex[] = await request(
    d.transaction('meta').objectStore('meta').getAll(prefixRange(indexPrefix)),
  );
  return new Map(rows.map((entry) => [entry.id, entry]));
}

export async function readArticleBodies(ids: string[]): Promise<(ArticleBody | undefined)[]> {
  const store = (await db()).transaction('meta').objectStore('meta');
  return Promise.all(ids.map((id) => request(store.get(bodyPrefix + id))));
}

export async function clearArticleIndex(): Promise<void> {
  const tx = (await db()).transaction(['posts', 'meta'], 'readwrite');
  const keys = await request(tx.objectStore('meta').getAllKeys(prefixRange(indexPrefix)));

  // ゴミ箱のカードは、後で本文ごと復元できるように残す。
  await commitWrites(tx, async () => {
    await Promise.all(
      keys.map(async (key) => {
        const id = String(key).slice(indexPrefix.length);
        const page = await request<Favorite | undefined>(tx.objectStore('posts').get(id));
        if (!page?.trashedAt) await changeArticle(tx, id);
      }),
    );
  });

  notify();
}

async function savedBookmarks(urls: string[]) {
  const keys = [...new Set(urls)].filter((url) => !isNoteUrl(url));
  const ids = await Promise.all(keys.map(bookmarkId));
  const posts = (await db()).transaction('posts').objectStore('posts');
  const rows = await Promise.all(ids.map((id) => request<Favorite | undefined>(posts.get(id))));
  return rows.filter(
    (p, i): p is Bookmark => p?.kind === 'bookmark' && p.url === keys[i] && !p.deletedAt && !p.trashedAt,
  );
}

function youtubeUrls(id: string) {
  const origin = socialOrigins.youtube;
  return [origin + '/watch?v=' + id, origin + '/shorts/' + id, origin + '/live/' + id];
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

// 再訪時は既存カードの不足分だけを補う。対象URLが複数あってもタブの読み取りは一度。
// その間にカードが変わっていないか、同期に回す直前に確認する。
async function fillSavedDetails<T>(
  urls: string[],
  needs: (page: Bookmark) => boolean,
  read: () => Promise<T | undefined>,
  apply: (page: Bookmark, value: T) => Bookmark | undefined,
  signal?: AbortSignal,
) {
  if (signal?.aborted) return;

  const targets = (await savedBookmarks(urls)).filter(needs);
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
      if (
        signal?.aborted ||
        !page ||
        page.deletedAt ||
        page.trashedAt ||
        page.updatedAt !== target.updatedAt ||
        !needs(page)
      )
        continue;

      const updated = apply(page, value);
      if (!updated) continue;
      updated.updatedAt = nextDate(page.updatedAt);
      await saveLocalChange(tx, updated, memoBase(page));
      changed = true;
    }
  });

  if (changed) notify();
}

// 画像が未指定の保存済みカードがある場合に限り、開いている動画のメタタグを読む。
// 同じ動画を別のURLで保存したカードにも、それぞれのURLで画像を再検証してから補う。
export function fillSavedVideoThumbnail(
  pageUrl: string,
  read: () => Promise<string | undefined>,
  signal: AbortSignal,
) {
  if (!isVideoPage(pageUrl)) return Promise.resolve();
  const id = youtubeVideoId(pageUrl);
  const urls = id ? youtubeUrls(id) : [mediaPost(pageUrl)?.url ?? pageUrl];
  return fillSavedDetails(
    [pageUrl, ...urls],
    (page) => page.pageImage === undefined && !page.attachments && !page.file && isVideoPage(page.url),
    async () => normalizeVideoThumbnail(pageUrl, await read()) || undefined,
    (page, image) => {
      const pageImage = normalizeVideoThumbnail(page.url, image);
      if (pageImage) return { ...page, pageImage };
    },
    signal,
  );
}

function canRefreshPixivPreview(page: Bookmark) {
  return !page.attachments && !page.pixiv?.coverCleared && !!pixivArtworkId(page.url);
}

export async function fillSavedPixiv(
  url: string,
  read: (canonical: string) => Promise<PixivWork | undefined>,
  signal?: AbortSignal,
) {
  const canonical = socialLink(socialOrigins.pixiv, url);
  if (!canonical) return;

  return fillSavedDetails(
    [url, canonical],
    (page) =>
      canRefreshPixivPreview(page) ||
      !(page.pixiv?.title && page.pixiv.tags?.length && (page.pixiv.authorId || page.authorOverride === '')),
    async () => normalizePixivWork(canonical, await read(canonical)),
    (page, work) => {
      // 作品情報は不足分だけを補う。プレビューは同じ作品の新しいURLがあれば更新する。
      const merged = normalizePixivWork(page.url, {
        ...work,
        ...page.pixiv,
        previewUrl: canRefreshPixivPreview(page)
          ? preferredPixivPreview(page.pixiv?.previewUrl, work.previewUrl)
          : page.pixiv?.previewUrl,
        coverSource: canRefreshPixivPreview(page)
          ? preferredPixivPreview(page.pixiv?.coverSource, work.coverSource)
          : page.pixiv?.coverSource,
        coverCleared: page.pixiv?.coverCleared,
      });
      if (merged && page.pixiv?.author && !page.pixiv.authorId && page.pixiv.author !== work.author)
        delete merged.authorId;
      if (JSON.stringify(page.pixiv) === JSON.stringify(merged)) return;
      if (page.title === new URL(page.url).hostname && merged?.title) page.title = merged.title;
      return { ...page, pixiv: merged };
    },
    signal,
  );
}

// 投稿日と作者は一緒に取得する。手動で消した項目は空のままにして、作品タグは明示的な保存時だけ更新する。
export function fillSavedNico(
  url: string,
  read: () => Promise<Pick<Bookmark, 'postedAt' | 'nicoAuthor'> | undefined>,
  signal: AbortSignal,
) {
  const work = mediaPost(url);
  if (!work || (work.network !== 'niconico' && work.network !== 'seiga')) return;

  const needsAuthor = (p: Bookmark) => p.authorOverride !== '' && !p.nicoAuthor?.id;
  const needsDate = (p: Bookmark) => !p.postedAt && !p.postedAtCleared;

  return fillSavedDetails(
    [url, work.url],
    (p) => needsAuthor(p) || needsDate(p),
    read,
    (page, info) => {
      const author = needsAuthor(page) && normalizeNicoAuthor(page.url, info.nicoAuthor);
      const date = needsDate(page) && publicationDate(info.postedAt);
      const addAuthor = author && (!page.nicoAuthor || (author.id && author.name === page.nicoAuthor.name));
      if (!date && !addAuthor) return;
      return { ...page, ...(date && { postedAt: date }), ...(addAuthor && { nicoAuthor: author }) };
    },
    signal,
  );
}

// リンクしか取れなかった投稿だけを補う。手動で消した本文は戻さない。
export function fillSavedSocialPost(
  url: string,
  read: () => Promise<PublicPost | undefined>,
  signal: AbortSignal,
  network: 'misskey' | 'mastodon' = 'misskey',
) {
  return fillSavedDetails(
    [url],
    (page) => page.social?.network === network && !page.social.author && !page.text && !page.textEdited,
    read,
    (page, post) => {
      const updated = normalizePost({
        ...page,
        social: { ...page.social, author: post.author },
        postedAt: page.postedAtCleared ? undefined : page.postedAt || post.postedAt,
        text: post.text,
      });
      if (updated.kind === 'bookmark' && updated.social?.author) return updated;
    },
    signal,
  );
}

export function fillSavedPublication(
  urls: string[],
  read: () => Promise<string | undefined>,
  signal: AbortSignal,
) {
  if (urls.some(isManualOnlyUrl)) return Promise.resolve();

  return fillSavedDetails(
    urls,
    (page) => !page.postedAt && !page.postedAtCleared,
    async () => publicationDate(await read()),
    (page, postedAt) => ({ ...page, postedAt }),
    signal,
  );
}

type BookmarkMode = 'capture' | 'new' | 'edit' | 'append-description' | 'youtube-channel';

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

// 作品情報を再取得できなかった場合は、前回の作者や作品タグを残す。
function mergeWorkDetails(page: Bookmark, old: Bookmark, input: BookmarkDraft, editing: boolean) {
  if (old.pixiv || page.pixiv?.previewUrl || page.pixiv?.coverSource) {
    const merged = { ...old.pixiv, ...page.pixiv };
    merged.previewUrl =
      editing || !canRefreshPixivPreview(old)
        ? old.pixiv?.previewUrl
        : preferredPixivPreview(old.pixiv?.previewUrl, page.pixiv?.previewUrl);
    merged.coverSource =
      editing || !canRefreshPixivPreview(old)
        ? old.pixiv?.coverSource
        : preferredPixivPreview(old.pixiv?.coverSource, page.pixiv?.coverSource);
    // 作者名が変わったときに、前の作者のIDを使い回さない。
    if (!page.pixiv?.authorId && old.pixiv?.author !== merged.author) delete merged.authorId;
    page.pixiv = normalizePixivWork(page.url, merged);
  }

  if (old.nicoAuthor) {
    const missingAuthorId = !page.nicoAuthor?.id && old.nicoAuthor.name === page.nicoAuthor?.name;
    if (editing || !page.nicoAuthor || missingAuthorId) page.nicoAuthor = old.nicoAuthor;
  }
  if (old.nicoTags && (!page.nicoTags || editing)) page.nicoTags = old.nicoTags;

  if (old.instagram) {
    if (!editing || input.instagram === undefined) page.instagram = old.instagram;
    else if (!page.instagram?.author) page.instagram = { authorCleared: true };
  }
}

function mergePublicationDate(page: Bookmark, old: Bookmark, input: BookmarkDraft, editing: boolean) {
  if (old.postedAt && (!editing || input.postedAt === undefined)) page.postedAt = old.postedAt;

  // 編集画面の空欄は利用者による削除。次の自動取得で日付を復活させない。
  const clearedNow = editing && old.postedAt && input.postedAt === '';
  const stillCleared = old.postedAtCleared && (!editing || !page.postedAt);
  if (clearedNow || stillCleared) {
    delete page.postedAt;
    page.postedAtCleared = true;
  }
}

// 表紙の指定を外したときと、最後の添付を消したときは自動補完を止める。
function rememberCoverChoice(item: Favorite, previous?: Attachments) {
  if (item.kind !== 'bookmark') return;
  const cleared = previous && (!item.attachments || previous.cover !== undefined);
  if (!pixivArtworkId(item.url)) {
    if (
      cleared &&
      item.attachments?.cover === undefined &&
      canKeepPageImage(item) &&
      normalizePageImage(item.url, '') === ''
    )
      item.pageImage = '';
    return;
  }
  if (item.attachments?.cover !== undefined) {
    if (item.pixiv?.coverCleared)
      item.pixiv = normalizePixivWork(item.url, { ...item.pixiv, coverCleared: undefined });
  } else if (cleared) {
    item.pixiv = { ...item.pixiv, coverCleared: true };
  }
}

function mergeBookmark(page: Bookmark, old: Bookmark, input: BookmarkDraft, mode: BookmarkMode) {
  const editing = mode === 'edit';

  page.savedAt = old.savedAt;
  page.tags = old.tags;
  if (old.file) page.file = old.file;
  if (old.file && old.memo && input.memo === undefined) page.memo = old.memo;
  if (editing && input.fileCloudUrl !== undefined) {
    const url = normalizeFileCloudUrl(old.file, input.fileCloudUrl);
    if (url) page.fileCloudUrl = url;
  } else if (old.fileCloudUrl) page.fileCloudUrl = old.fileCloudUrl;

  if (old.attachments && (!editing || input.attachments === undefined)) page.attachments = old.attachments;
  if (old.social) page.social = old.social;
  // 再取得した候補で利用者が選んだ画像や「画像なし」の指定を置き換えない。
  if (old.url === page.url && old.pageImage !== undefined && (!editing || page.pageImage === undefined))
    page.pageImage = old.pageImage;
  else if (!editing && old.attachments && page.pageImage && isVideoPage(page.url)) delete page.pageImage;
  if (old.authorOverride !== undefined && (!editing || input.authorOverride === undefined)) {
    page.authorOverride = old.authorOverride;
  }
  if (old.avatarOverride && (!editing || input.avatarOverride === undefined)) {
    page.avatarOverride = old.avatarOverride;
  }
  if (!editing || input.youtubeChannel === undefined) {
    if (old.youtubeChannel !== undefined) page.youtubeChannel = old.youtubeChannel;
    else delete page.youtubeChannel;
  }

  if (old.textEdited || (editing && page.text !== old.text && isSocialBookmark(old))) page.textEdited = true;
  if (mode === 'capture' && old.textEdited) page.text = old.text;

  mergeWorkDetails(page, old, input, editing);
  mergePublicationDate(page, old, input, editing);
  if (editing) {
    // 最後の添付を外したうえでページ画像を選び直した場合は、新しい指定を残す。
    if (input.attachments !== undefined && (page.attachments || !input.pageImage || !page.pageImage))
      rememberCoverChoice(page, old.attachments);
    return;
  }

  // 自動取得で補えるのは初期タイトルと空欄。入力済みの内容は利用者のものを優先する。
  const defaultTitle = old.title === new URL(old.url).hostname || old.title === old.pixiv?.title;
  if (!defaultTitle) page.title = old.title;
  else if (page.pixiv?.title) page.title = page.pixiv.title;

  if (old.text) {
    const append = mode === 'append-description' && !old.text.includes(page.text);
    page.text = append ? old.text + '\n\n' + page.text : old.text;
  }
  if (old.memo) page.memo = old.memo;
}

// 保存時刻や記事本文は比較しない。記事本文はカードとは別に版を管理する。
function sameBookmarkContent(page: Bookmark, old: Bookmark): boolean {
  return (
    page.title === old.title &&
    page.pageImage === old.pageImage &&
    page.text === old.text &&
    JSON.stringify(page.file) === JSON.stringify(old.file) &&
    page.fileCloudUrl === old.fileCloudUrl &&
    page.memo === old.memo &&
    page.authorOverride === old.authorOverride &&
    page.avatarOverride === old.avatarOverride &&
    page.youtubeChannel === old.youtubeChannel &&
    page.textEdited === old.textEdited &&
    (page.attachments === old.attachments ||
      JSON.stringify(page.attachments) === JSON.stringify(old.attachments)) &&
    page.postedAt === old.postedAt &&
    page.postedAtCleared === old.postedAtCleared &&
    JSON.stringify(page.nicoAuthor) === JSON.stringify(old.nicoAuthor) &&
    JSON.stringify(page.nicoTags) === JSON.stringify(old.nicoTags) &&
    JSON.stringify(page.instagram) === JSON.stringify(old.instagram) &&
    JSON.stringify(page.social) === JSON.stringify(old.social) &&
    JSON.stringify(page.pixiv) === JSON.stringify(old.pixiv)
  );
}

export async function saveBookmark(
  input: BookmarkDraft,
  mode: BookmarkMode = 'capture',
  article?: ArticleText | null,
  action?: SocialAction,
  source?: Pick<SocialSource, 'network' | 'author'> & { pageUrl?: string },
  preview = false,
  baseMemo?: string,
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
    if (mode === 'new') throw new SavedLinkError(old);

    mergeBookmark(page, old, input, mode);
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
    await saveLocalChange(tx, page, old && memoBase(old));
    indexFileCard(tx, page, prior);
  });

  notify();
  return unchanged ?? page;
}

// 独立メモは外部ページの再取得・同じURLとの統合を行わない。編集した版を
// 保存直前に照合し、他のタブや同期で変わったメモやタグを上書きしない。
export async function saveNote(input: NoteInput, current?: Bookmark): Promise<Bookmark> {
  // 内部キーのハッシュ計算だけは、トランザクションが始まる前に終えておく。
  const target = current ?? (await createNote(input));
  const tx = (await db()).transaction(['posts', 'pending'], 'readwrite');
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
      JSON.stringify(old.tags) === JSON.stringify(tags)
    )
      return old;
    saved = { ...old, ...fields, tags, updatedAt: nextDate(old.updatedAt) };
  } else if (old) {
    throw new UserError(uiText('保存できませんでした。', 'Couldn’t save.'));
  }

  await commitWrites(tx, () => saveLocalChange(tx, saved, old && memoBase(old)));
  // この画面では、いま保存したメモを直接反映できる。別タブは従来どおり読み直す。
  notify(new Map([[saved.id, { previous: old?.updatedAt ?? null, item: libraryRow(saved) }]]));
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

export function updateMemo(id: string, memo: string, baseMemo?: string) {
  return updateAnnotations(id, { memo }, undefined, baseMemo);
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
): Promise<void> {
  const tx = (await db()).transaction(['posts', 'pending'], 'readwrite');
  const store = tx.objectStore('posts');
  const item = await request<Favorite | undefined>(store.get(id));
  if (!item || item.deletedAt || item.trashedAt || (allowed && !allowed(item))) {
    throw new UserError(uiText('保存先の投稿が見つかりません。', 'Saved post not found.'));
  }

  const before = memoBase(item);
  const previousImages = item.attachments;
  if (!applyAnnotations(item, changes, baseMemo)) return;
  if (changes.attachments !== undefined) rememberCoverChoice(item, previousImages);
  const previous = item.updatedAt;
  item.updatedAt = nextDate(previous);
  await commitWrites(tx, () => saveLocalChange(tx, item, before));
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

export const TRASH_TTL = 30 * 86_400_000;

export function expiredInTrash(post: Favorite, now = Date.now()) {
  return !!post.trashedAt && Date.parse(post.trashedAt) + TRASH_TTL <= now;
}

export type TrashAction = 'move' | 'restore' | 'purge' | 'expire';

function canChangeTrash(item: Favorite, action: TrashAction | 'delete', now: number) {
  if (item.deletedAt) return false;
  switch (action) {
    case 'move':
      return !item.trashedAt;
    case 'restore':
      return !!item.trashedAt && !expiredInTrash(item, now);
    case 'expire':
      return expiredInTrash(item, now);
    case 'purge':
      return !!item.trashedAt;
    case 'delete':
      return true; // 保守用の完全削除だけはゴミ箱を経由しない。
  }
}

// ゴミ箱から完全に削除するときは、取り消し用に控えた変更前の本文やタグも残さない。
async function dropMcpHistory(tx: IDBTransaction, removed: ReadonlySet<string>) {
  if (!removed.size) return;
  const meta = tx.objectStore('meta');
  const history = await request<McpChange[] | undefined>(meta.get(historyKey));
  if (!history?.length) return;
  const keep = history.filter((row) => !removed.has(row.id));
  if (keep.length !== history.length) meta.put(keep, historyKey);
}

async function changeTrash(
  ids: string[],
  action: TrashAction | 'delete',
  revisions?: ReadonlyMap<string, string>,
  now = Date.now(),
  imported?: ReadonlyMap<string, Bookmark>,
) {
  const tx = (await db()).transaction(['posts', 'pending', 'meta'], 'readwrite');
  const store = tx.objectStore('posts');
  const removed = new Set<string>();
  const hidden = new Set<string>();
  let changed = 0;

  await commitWrites(tx, async () => {
    const unique = [...new Set(ids)];
    for (let i = 0; i < unique.length; i += 64) {
      await Promise.all(
        unique.slice(i, i + 64).map(async (id) => {
          const item = await request<Favorite | undefined>(store.get(id));
          // 別タブですでに復元・再削除したカードを、古い画面から変更しない。
          if (!item || (revisions && revisions.get(id) !== item.updatedAt)) return;
          if (!canChangeTrash(item, action, now)) return;
          // 同日時の同期による内容変更や、本体とは別に追加された記事本文も保護する。
          if (imported) {
            const original = imported.get(id);
            if (
              !original ||
              item.updatedAt !== original.updatedAt ||
              (item.attachments && !original.attachments) ||
              JSON.stringify(item) !== JSON.stringify(original)
            )
              return;
            if ((await request(tx.objectStore('meta').getKey(versionPrefix + id))) !== undefined) return;
          }

          const updatedAt = nextDate(item.updatedAt);
          if (action === 'move' || action === 'restore') {
            if (action === 'move') item.trashedAt = new Date(now).toISOString();
            else delete item.trashedAt;
            await saveLocalChange(tx, { ...item, updatedAt }, memoBase(item));
          } else {
            // 他の端末にも削除を伝えるため、内容を含まない削除記録だけ残す。
            let article: string | undefined;
            if (item.kind === 'bookmark') {
              dropLocalFile(tx, id);
              if (!item.url.startsWith(localFileUrl) && !isNoteUrl(item.url))
                article = await changeArticle(tx, id, undefined, updatedAt);
            }
            const deletion: PendingChange = { id, updatedAt };
            if (action === 'expire') deletion.expired = { from: item.updatedAt, article };
            indexSavedLink(tx, item, true);
            tx.objectStore('meta').delete('memo-draft:card:' + id);
            tx.objectStore('meta').delete(cardPinPrefix + id);
            store.put(deletionMarker(item.kind, id, updatedAt));
            tx.objectStore('pending').put(deletion);
            removed.add(id);
          }
          if (action !== 'restore') hidden.add(id);
          changed++;
        }),
      );
    }
    await dropSearchChoices(tx, hidden);
    await dropMcpHistory(tx, removed);
  });

  if (changed) notify();
  return changed;
}

export function undoMigration(added: readonly Bookmark[]) {
  const originals = new Map(added.map((card) => [card.id, card]));
  return changeTrash([...originals.keys()], 'move', undefined, Date.now(), originals);
}

export function updateTrash(items: Favorite[], action: TrashAction, now = Date.now()) {
  const revisions = new Map(items.map((item) => [item.id, item.updatedAt]));
  return changeTrash(
    items.map((item) => item.id),
    action,
    revisions,
    now,
  );
}

export async function removePosts(ids: string[]): Promise<void> {
  await changeTrash(ids, 'delete');
}

// 同時刻なら削除を優先する。それでも同じなら、正規化した内容を比較して
// どの端末でも同じ版を採用する。remote は validatedRecord で正規化済み。
export function preferRemote(remote: Favorite, local?: Favorite): boolean {
  if (!local) return true;
  if (remote.updatedAt !== local.updatedAt) return remote.updatedAt > local.updatedAt;
  if (!!remote.deletedAt !== !!local.deletedAt) return !!remote.deletedAt;
  if (!!remote.trashedAt !== !!local.trashedAt) return !!remote.trashedAt;
  return JSON.stringify(remote) > JSON.stringify(normalizePost(local));
}

// 旧版で編集したカードから抜けた指定だけを補う。空文字は利用者による解除なので補わない。
// 完全削除後に同じURLを保存し直すとIDは同じになるため、初回保存日時も照合する。
function retainBookmarkChoices(item: Favorite, other: Favorite): Favorite {
  if (
    item.kind !== 'bookmark' ||
    other.kind !== 'bookmark' ||
    item.deletedAt ||
    other.deletedAt ||
    item.url !== other.url ||
    item.savedAt !== other.savedAt
  )
    return item;
  // 旧版でYouTubeのチャンネルとサムネイルがともに抜けている場合は一度に補う。
  let repaired = item;
  for (const field of bookmarkChoices) {
    if (field === 'pageImage' && !canKeepPageImage(item)) continue;
    if (item[field] === undefined && other[field] !== undefined)
      repaired = { ...repaired, [field]: other[field] };
  }
  return repaired;
}

export interface PendingMemoConflict {
  id: string;
  localMemo: string;
  remoteMemo: string;
  localUpdatedAt: string;
  remoteUpdatedAt: string;
  remoteYoutubeChannel?: string;
  remotePageImage?: string;
}

interface MergeOptions {
  onConflict?: (conflict: PendingMemoConflict) => void;
  onUnverified?: (post: Favorite) => void;
}

// 送信に成功しても、その応答を受け取る前に通信が切れることがある。
// 先に送信するメモを控え、復旧後の読み取りで自分の送信分を識別できるようにする。
export async function rememberOutgoingMemos(posts: Favorite[]): Promise<void> {
  const tx = (await db()).transaction('pending', 'readwrite');
  const pending = tx.objectStore('pending');
  await commitWrites(tx, async () => {
    for (const post of posts) {
      if (post.deletedAt || post.trashedAt) continue;
      const edit = await request<PendingChange | undefined>(pending.get(post.id));
      if (!edit?.memoBase || edit.updatedAt < post.updatedAt) continue;
      pending.put({ ...edit, unverifiedMemo: memoBase(post) });
    }
  });
}

// 未設定だった動画を一方の端末で自動補完し、もう一方で明示的に外した場合、
// 補完の時刻が後でも解除を優先する。解除後に選び直した場合には適用しない。
function videoCoverCleared(local: Favorite, remote: MemoBase, base: MemoBase) {
  return (
    local.kind === 'bookmark' &&
    base.pageImage === undefined &&
    local.pageImage !== undefined &&
    remote.pageImage !== undefined &&
    (local.pageImage === '') !== (remote.pageImage === '') &&
    isVideoPage(local.url)
  );
}

// メモをどちらから取るかと投稿者・共有画像の変更は別々に判定する。
function mergedChoice(field: BookmarkChoice, local: Bookmark, remote: MemoBase, base: MemoBase) {
  const here = local[field];
  const there = remote[field];
  if (there === undefined || here === there) return here;
  if (here === undefined || here === base[field]) return there;
  if (there === base[field]) return here;
  if (field === 'pageImage' && videoCoverCleared(local, remote, base)) return '';

  // 両端で別々に変更した場合は新しい指定を優先し、同時刻なら端末によらず同じ値にそろえる。
  if (local.updatedAt === remote.updatedAt) return here < there ? here : there;
  return local.updatedAt > remote.updatedAt ? here : there;
}

// 自動統合の時刻は受信時刻まで進めない。元の両方の版を区別できる
// 最小の差に留め、遅れて届く削除と同時刻になったら preferRemote で削除を優先する。
function mergedDate(local: Favorite, remote: Pick<Favorite, 'updatedAt'>, mode: 'auto' | 'manual' = 'auto') {
  const latest = local.updatedAt > remote.updatedAt ? local.updatedAt : remote.updatedAt;
  return mode === 'manual' ? nextDate(latest) : new Date(Date.parse(latest) + 1).toISOString();
}

// 統合や明示的な選択が済んだら、次に照合するのは今回受信した版。
// 端末にあるメモを選んだ場合も、新しい更新として相手に届ける。
function saveMergedMemo(
  tx: IDBTransaction,
  item: Favorite,
  memo: string,
  local: Favorite,
  remote: MemoBase,
  base?: MemoBase,
  mode: 'auto' | 'manual' = 'auto',
) {
  const merged = { ...item, updatedAt: mergedDate(local, remote, mode) };
  if (memo) merged.memo = memo;
  else delete merged.memo;

  if (base && local.kind === 'bookmark' && merged.kind === 'bookmark' && merged.url === local.url) {
    for (const field of bookmarkChoices) {
      if (field === 'pageImage' && !canKeepPageImage(merged)) continue;
      const choice = mergedChoice(field, local, remote, base);
      if (choice !== undefined) merged[field] = choice;
    }
  }

  tx.objectStore('posts').put(merged);
  tx.objectStore('pending').put({ id: merged.id, updatedAt: merged.updatedAt, memoBase: remote });
  indexFileCard(tx, merged, local);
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
  if (local.kind === 'bookmark' && conflict.remoteYoutubeChannel !== undefined)
    remote.youtubeChannel = normalizeYoutubeChannel(local.url, conflict.remoteYoutubeChannel);
  if (local.kind === 'bookmark' && conflict.remotePageImage !== undefined)
    remote.pageImage = normalizePageImage(local.url, conflict.remotePageImage);
  const selected = choice === 'local' ? conflict.localMemo : conflict.remoteMemo;
  await commitWrites(tx, () => saveMergedMemo(tx, local, selected, local, remote, edit.memoBase, 'manual'));
  notify();
}

// 片方の端末で外した共有タグを、もう片方でメモを保存したときに復活させない。
// 編集前に両端末が持っていたタグだけを対象にし、新しいタグの和集合は作らない。
function removedBaseTags(local: Favorite, remote: Favorite, base: MemoBase) {
  const previous = base.tags;
  if (!previous?.length || remote.updatedAt <= base.updatedAt || local.savedAt !== remote.savedAt) return [];
  return previous.filter((tag) => !local.tags.includes(tag) || !remote.tags.includes(tag));
}

function retainTagRemovals(item: Favorite, removed: string[]): Favorite {
  if (!removed.length) return item;
  const tags = item.tags.filter((tag) => !removed.includes(tag));
  return tags.length === item.tags.length ? item : { ...item, tags };
}

// 一方で画像やチャンネルを変更し、もう一方でタグを変更している場合がある。
// 片側だけが指定を変えたときは、反対側のカードに新しい指定を反映する。
function oppositeBookmark(local: Favorite, remote: Favorite, base: MemoBase) {
  if (local.kind !== 'bookmark' || remote.kind !== 'bookmark') return;
  for (const field of bookmarkChoices) {
    if (local[field] === remote[field]) continue;
    const changedHere = local[field] !== undefined && local[field] !== base[field];
    const changedThere = remote[field] !== undefined && remote[field] !== base[field];
    if (changedHere !== changedThere) return changedHere ? remote : local;
  }
}

// 編集前・手元・保存先の三つを比較する。時刻だけで判断すると、まだ届いていなかった
// 別端末のメモを新しい下書きで消してしまう。
async function mergePendingMemo(
  tx: IDBTransaction,
  local: Favorite,
  remote: Favorite,
  { onConflict, onUnverified }: MergeOptions,
): Promise<boolean | undefined> {
  if (!onConflict || local.deletedAt || local.trashedAt || remote.deletedAt || remote.trashedAt) return;
  // 完全削除後に保存し直した同じURLへ、以前の投稿者や画像の指定を移さない。
  if (
    local.kind === 'bookmark' &&
    local.savedAt !== remote.savedAt &&
    (youtubeVideoId(local.url) ||
      local.pageImage !== undefined ||
      (remote.kind === 'bookmark' && remote.pageImage !== undefined))
  )
    return;
  const pending = tx.objectStore('pending');
  const edit = await request<PendingChange | undefined>(pending.get(local.id));
  if (!edit?.memoBase || edit.updatedAt !== local.updatedAt) return;
  const base = edit.memoBase;

  // キャッシュが送信内容と一致しても、保存先には別の版が届いている可能性がある。
  // 直接確認するまでは編集前のメモを残し、通信が切れても自分の送信分だけは識別する。
  const unverified = edit.unverifiedMemo;
  const received = memoBase(remote);
  if (
    unverified?.updatedAt === remote.updatedAt &&
    unverified.memo === received.memo &&
    (!unverified.tags || JSON.stringify(unverified.tags) === JSON.stringify(received.tags)) &&
    bookmarkChoices.every((field) => unverified[field] === received[field])
  ) {
    // 送信後に追記していたら、次の送信で手がかりを置き換える前に前回分を確認する。
    if (local.updatedAt > remote.updatedAt) {
      onUnverified?.(remote);
      return false;
    }
    return;
  }
  const localMemo = local.memo ?? '';
  const remoteMemo = received.memo;
  const removed = removedBaseTags(local, remote, base);
  let preferred: Favorite;
  let tagOnly = false;
  if (localMemo === remoteMemo) {
    if (remote.updatedAt <= base.updatedAt) return;
    const opposite = oppositeBookmark(local, remote, base);
    preferred = opposite ?? (preferRemote(remote, local) ? remote : local);
    tagOnly = !opposite && !videoCoverCleared(local, received, base);
  } else if (localMemo !== base.memo && remoteMemo !== base.memo) {
    // メモの選択を待つ間もタグを使う機能がある。メモは保留したまま解除だけ先に反映する。
    const current = retainTagRemovals(local, removed);
    if (current !== local) {
      current.updatedAt = mergedDate(local, received);
      await commitWrites(tx, () => saveLocalChange(tx, current, base));
      notify();
    }
    onConflict({
      id: local.id,
      localMemo,
      remoteMemo,
      localUpdatedAt: current.updatedAt,
      remoteUpdatedAt: remote.updatedAt,
      ...(received.youtubeChannel !== undefined && { remoteYoutubeChannel: received.youtubeChannel }),
      ...(received.pageImage !== undefined && { remotePageImage: received.pageImage }),
    });
    return current !== local;
  } else if (remoteMemo === base.memo && remote.updatedAt <= base.updatedAt) {
    // 保存先が編集前のままなら、この端末の変更をそのまま送れる。
    // 編集前と同じ版でも、旧版の端末が読み落とした指定は照合する。
    if (remote.updatedAt === base.updatedAt && retainBookmarkChoices(local, remote) !== local) return;
    return false;
  } else {
    // 例えば手元でタイトル、別端末でメモを編集したときは両方を残す。
    preferred = localMemo !== base.memo ? remote : local;
  }
  let item = retainTagRemovals(preferred, removed);
  if (tagOnly && item === preferred) return;
  const memo = localMemo !== base.memo ? localMemo : remoteMemo;
  if (
    item.kind === 'bookmark' &&
    local.kind === 'bookmark' &&
    !item.file &&
    item.url.startsWith(localFileUrl) &&
    item.url === local.url &&
    local.file
  )
    item = { ...item, file: local.file };

  await commitWrites(tx, () => saveMergedMemo(tx, item, memo, local, received, base));
  notify();
  return true;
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
      await commitWrites(tx, () =>
        saveMergedMemo(tx, repaired, repaired.memo ?? '', local, memoBase(remote)),
      );
      notify();
      return true;
    }
  }
  if (!useRemote) return false;

  await commitWrites(tx, async () => {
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

    if (expired?.article) {
      // 自動削除と一緒に作った本文の削除記録だけを取り消し、同期先から本文を取り直す。
      const meta = tx.objectStore('meta');
      const key = versionPrefix + remote.id;
      const version = await request<ArticleVersion | undefined>(meta.get(key));
      if (version?.digest === null && version.updatedAt === expired.article) meta.delete(key);
    }
    if (remote.deletedAt) {
      tx.objectStore('meta').delete('memo-draft:card:' + remote.id);
      tx.objectStore('meta').delete(cardPinPrefix + remote.id);
    }
    if (remote.deletedAt && local) await dropMcpHistory(tx, new Set([remote.id]));
    if ((remote.deletedAt || remote.trashedAt) && local) await dropSearchChoices(tx, new Set([remote.id]));
    if (remote.kind === 'bookmark' && remote.deletedAt) {
      dropLocalFile(tx, remote.id);
      if (!local || (!local.url.startsWith(localFileUrl) && !isNoteUrl(local.url)))
        await changeArticle(tx, remote.id, undefined, remote.deletedAt);
    }
    posts.put(remote);
    if (remote.deletedAt && local) indexSavedLink(tx, local, true);
    else indexSavedLink(tx, remote);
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

export async function markSynced(id: string, updatedAt: string): Promise<void> {
  const tx = (await db()).transaction('pending', 'readwrite');
  await commitWrites(tx, async () => {
    const store = tx.objectStore('pending');
    const pending = await request<PendingChange | undefined>(store.get(id));

    if (pending?.updatedAt === updatedAt) {
      store.delete(id);
    } else if (pending?.unverifiedMemo?.updatedAt === updatedAt) {
      // 直接確認できた送信分まで比較元を進め、送信中の再編集は次回の同期に残す。
      store.put({ id, updatedAt: pending.updatedAt, memoBase: pending.unverifiedMemo });
    }
  });
}

export async function markAllPending(): Promise<void> {
  const tx = (await db()).transaction(['posts', 'pending'], 'readwrite');
  const pending = tx.objectStore('pending');

  await commitWrites(tx, async () => {
    // 再接続で全件を照合するときも、まだ送れていない編集の比較元を消さない。
    const existing = new Set(await request(pending.getAllKeys()));
    await scanRecords(tx.objectStore('posts'), ({ id, updatedAt }) => {
      if (!existing.has(id)) pending.put({ id, updatedAt, recheck: true });
    });
  });
}

// 全件照合用の行とカードを同じ時点で読む。前回の転送結果が未確認の行は対象外。
export async function readRecheck(id: string) {
  const tx = (await db()).transaction(['pending', 'posts']);
  const row = await request<PendingChange | undefined>(tx.objectStore('pending').get(id));
  if (!row?.recheck || row.unverifiedMemo || row.memoBase || row.expired) return;
  const post = await request<Favorite | undefined>(tx.objectStore('posts').get(id));
  if (post && !post.deletedAt && !post.trashedAt && post.updatedAt === row.updatedAt) return post;
}

// 大きな一覧ではカードと送信状態を同一時点でまとめて読む。
// 編集前のメモや画像が入るため、送信待ちの値を一度に全件は保持しない。
export async function batchRechecks(ids: ReadonlyMap<string, unknown>) {
  const tx = (await db()).transaction(['pending', 'posts']);
  const pending = tx.objectStore('pending');
  const blocked = new Map<string, string | null>();
  let start: IDBKeyRange | undefined;
  for (;;) {
    const rows = await request<PendingChange[]>(pending.getAll(start, 256));
    for (const row of rows) {
      if (ids.has(row.id))
        blocked.set(
          row.id,
          row.recheck && !row.unverifiedMemo && !row.memoBase && !row.expired ? row.updatedAt : null,
        );
    }
    if (rows.length < 256) break;
    start = IDBKeyRange.lowerBound(rows[rows.length - 1].id, true);
  }
  const posts: Favorite[] = [];
  await scanRecords(tx.objectStore('posts'), (post) => {
    if (!ids.has(post.id) || post.deletedAt || post.trashedAt) return;
    if (blocked.has(post.id) && blocked.get(post.id) !== post.updatedAt) return;
    posts.push(post);
  });
  return posts;
}

// 照合の途中で編集されていれば、たとえ同時刻でもその変更は通常の送信対象に残す。
export async function finishRechecks(confirmed: ReadonlyMap<string, string>) {
  if (!confirmed.size) return;
  const tx = (await db()).transaction('pending', 'readwrite');
  const store = tx.objectStore('pending');
  await commitWrites(tx, async () => {
    await Promise.all(
      Array.from(confirmed, async ([id, updatedAt]) => {
        const row = await request<PendingChange | undefined>(store.get(id));
        if (
          row?.recheck &&
          !row.unverifiedMemo &&
          !row.memoBase &&
          !row.expired &&
          row.updatedAt === updatedAt
        )
          store.delete(id);
      }),
    );
  });
}

export const CARD_VERSIONS_KEY = 'truefav:card-versions-v1';
export const LAST_SYNC_KEY = 'truefav:last-sync';

// 本文を転送している間も、別のタブや拡張の右クリックからカードを編集できる。
// 送信待ちの確認と完了日時の記録を同じトランザクションにし、途中の編集を取りこぼさない。
export async function commitSyncResult(
  completedAt: string,
  conflicts: ReadonlyMap<string, PendingMemoConflict>,
  articleStamp: string | undefined,
): Promise<boolean> {
  const tx = (await db()).transaction(['pending', 'meta'], 'readwrite');
  const pending = tx.objectStore('pending');
  let ready = false;
  await commitWrites(tx, async () => {
    if ((await request(pending.count())) !== conflicts.size) return;
    if ((await request(tx.objectStore('meta').get(articleChangeKey))) !== articleStamp) return;
    if (conflicts.size) {
      // 表示予定の競合だけが残る場合は再送せず、前回の完了日時を維持する。
      const edits = await request<PendingChange[]>(pending.getAll());
      ready = edits.every(({ id, updatedAt }) => conflicts.get(id)?.localUpdatedAt === updatedAt);
      return;
    }
    tx.objectStore('meta').put(completedAt, LAST_SYNC_KEY);
    ready = true;
  });
  return ready;
}

// 保存した検索条件などを、別のタブからの変更を上書きせず読み書きする。
export async function metaTransaction() {
  return (await db()).transaction('meta', 'readwrite');
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  if (isCredentialKey(key)) return (await readCredential<T>(await db(), key)).value;
  const store = (await db()).transaction('meta').objectStore('meta');
  return request(store.get(key));
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  if (isCredentialKey(key)) value = await protectCredential(key, value);
  const tx = (await db()).transaction('meta', 'readwrite');
  await commitWrites(tx, () => {
    tx.objectStore('meta').put(value, key);
  });
}

// 一覧のピンはこの端末の表示設定。本文や更新日時に触れず、ゴミ箱から戻した際には維持する。
export const cardPinPrefix = 'library-card-pin:';
type CardPin = { id: string; order: number };
export async function listCardPins(): Promise<string[]> {
  const store = (await db()).transaction('meta').objectStore('meta');
  const rows: CardPin[] = await request(store.getAll(prefixRange(cardPinPrefix)));
  return rows.sort((a, b) => b.order - a.order).map((pin) => pin.id);
}

export async function setCardPin(id: string, pinned: boolean) {
  const tx = (await db()).transaction(['meta', 'posts'], 'readwrite');
  const meta = tx.objectStore('meta');
  await commitWrites(tx, async () => {
    const key = cardPinPrefix + id;
    if (!pinned) {
      meta.delete(key);
      return;
    }
    const post: Favorite | undefined = await request(tx.objectStore('posts').get(id));
    if (!post || post.trashedAt || post.deletedAt)
      throw new UserError(uiText('保存先の投稿が見つかりません。', 'Saved post not found.'));
    // 時計の変更や別タブでの同時操作に左右されないように、同じトランザクションで順番を決める。
    const rows: CardPin[] = await request(meta.getAll(prefixRange(cardPinPrefix)));
    if (rows.some((pin) => pin.id === id)) return;
    const order = rows.reduce((max, pin) => Math.max(max, pin.order), 0) + 1;
    meta.put({ id, order }, key);
  });
}

// 未保存の原稿はカードとは別に扱う。同期キューや検索索引、バックアップに入れない。
export type MemoDraft = { revision: string; memo: string; title?: string; site?: string };
export type DraftTarget = 'new-note' | 'new-link' | `card:${string}`;
export function readMemoDraft(target: DraftTarget) {
  return getMeta<MemoDraft>('memo-draft:' + target);
}
export async function changeMemoDraft(target: DraftTarget, expected?: string, next?: MemoDraft) {
  const key = 'memo-draft:' + target;
  const tx = (await db()).transaction(['meta', 'posts'], 'readwrite');
  await commitWrites(tx, async () => {
    const store = tx.objectStore('meta');
    const current: MemoDraft | undefined = await request(store.get(key));
    // 同じカードを別タブでも編集しているときに、相手の下書きを上書き・削除しない。
    if (current?.revision !== expected) throw Error('Draft changed');
    if (next && target.startsWith('card:')) {
      const item: Favorite | undefined = await request(tx.objectStore('posts').get(target.slice(5)));
      if (!item || item.deletedAt || item.trashedAt) throw Error('Card unavailable');
    }
    if (next) store.put(next, key);
    else store.delete(key);
  });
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

// AIの依頼を識別する番号と取消に必要な差分は、この端末内にだけ残す。
const historyKey = 'truefav-mcp-history';
export interface McpChange {
  op: WriteOp;
  id: string;
  requestId: string;
  applied: string;
  revision: string;
  before?: string;
  tags?: string[];
  memo?: string;
  length?: number;
}
export async function mcpHistory() {
  return (await getMeta<McpChange[]>(historyKey)) ?? [];
}

// 呼び出し元は共有設定のロックを保持。別タブの処理済み記録とカードの版も同じ取引で再確認する。
export async function commitMcpRequest(
  key: string,
  input: McpRequest,
  decision: 'approve' | 'auto' | 'dismiss',
  source: 'local' | 'remote' = 'local',
  shareTag?: string,
) {
  const change = parseMcpRequest(input);
  const made =
    decision === 'dismiss'
      ? undefined
      : change.op === 'note'
        ? await createNote({ title: change.title, memo: change.memo, tags: change.tags })
        : change.op === 'bookmark'
          ? await createBookmark({
              url: change.url,
              title: change.title ?? '',
              text: '',
              memo: change.memo,
              tags: change.tags,
            })
          : undefined;
  const link = made && change.op === 'bookmark' ? await prepareSavedLink(made.url) : undefined;
  const tx = (await db()).transaction(['posts', 'meta', 'pending'], 'readwrite');
  const store = tx.objectStore('posts');
  const meta = tx.objectStore('meta');
  const reply: { result: 'applied' | 'conflict' | 'dismissed' | 'done' } = { result: 'conflict' };

  await commitWrites(tx, async () => {
    // クラウドとローカルは同時に使える。表示元の受信箱の許可と処理済み番号だけを見る。
    if (source === 'remote' && decision === 'auto') return;
    if (shareTag !== undefined && (decision !== 'approve' || !made)) return;
    const sourceKey = source === 'remote' ? 'truefav-mcp-remote' : 'truefav-mcp-export';
    const entry = await request<ExportRecord | RemotePublisher | undefined>(meta.get(sourceKey));
    const inbox = entry?.inbox;
    if (
      !entry ||
      !inbox ||
      inbox.key !== key ||
      entry.state.unverified ||
      entry.state.paused ||
      entry.state.problem ||
      (source === 'remote' && sharingExpiresAt(entry.state) <= Date.now())
    )
      return;
    if (inbox.done.includes(change.requestId)) {
      reply.result = 'done';
      return;
    }
    const record = () => {
      inbox.done.push(change.requestId);
      meta.put(entry, sourceKey);
    };
    if (decision === 'dismiss') {
      record();
      reply.result = 'dismissed';
      return;
    }
    if (
      !inbox.allowed.includes(change.op) ||
      (decision === 'auto' && (!inbox.automatic || change.op === 'replace'))
    )
      return;
    const id = 'id' in change ? change.id : made!.id;
    const current = await request<Favorite | undefined>(store.get(id));
    const history = (await request<McpChange[] | undefined>(meta.get(historyKey))) ?? [];
    if (history.some((row) => row.requestId === change.requestId)) return;
    const revision = nextDate(current?.updatedAt);
    const log: McpChange = {
      id,
      op: change.op,
      requestId: change.requestId,
      revision,
      applied: new Date().toISOString(),
    };
    if ('id' in change) {
      // 元の共有タグを外した、ゴミ箱に入れた、利用者が書き直した、といった変更を必ず優先する。
      const scope = entry.state;
      if (
        !current ||
        current.updatedAt !== change.base ||
        !(source === 'remote'
          ? matchesRemoteCard(current, scope)
          : matchesMcpTag(current, scope.tag, scope.files, scope.memos))
      )
        return;
      const next = { ...current, updatedAt: revision };
      log.before = current.updatedAt;
      if (change.op === 'tags') {
        log.tags = current.tags;
        const tags = [...new Set([...current.tags, ...change.tags])];
        if (tags.length > 32) return;
        next.tags = normalizeTags(tags);
      } else if (change.op === 'append') {
        log.length = current.memo?.length ?? 0;
        const memo = current.memo ? current.memo + '\n\n' + change.memo : change.memo;
        if (memo.length > 100000) return;
        next.memo = memo;
      } else {
        if (!scope.memos || decision !== 'approve') return;
        // 分割先の全文をAIが読んだ保証はないため、検索索引が抜粋なら置き換えを拒否する。
        if (source === 'remote' && !memoFitsIndex(current, scope)) return;
        log.memo = current.memo;
        next.memo = change.memo;
      }
      await saveLocalChange(tx, next, memoBase(current));
    } else {
      // 新規作成で既存のURLや削除記録を上書きしない。
      if (!made || current || (link && (await otherSavedLink(tx, id, link)))) return;
      if (shareTag !== undefined) {
        // 画面を開いた後に共有範囲が変わった場合、別のタグに読み替えず再確認を求める。
        if (!canAddMcpTag(made, entry.state, shareTag)) return;
        made.tags.push(shareTag);
      }
      made.updatedAt = revision;
      if (await domainTagsEnabled(tx)) made.tags = withDomainTag(made.url, made.tags);
      await saveLocalChange(tx, made);
    }
    record();
    meta.put([log, ...history].slice(0, 100), historyKey);
    reply.result = 'applied';
  });
  if (reply.result === 'applied') notify();
  return reply.result;
}

// 直前までAIが変更した版だけを新しい順に戻す。作成の取消は通常のゴミ箱へ移す。
export async function undoMcpChanges(ids: string[]) {
  const selected = new Set(ids);
  const tx = (await db()).transaction(['posts', 'meta', 'pending'], 'readwrite');
  const meta = tx.objectStore('meta');
  const store = tx.objectStore('posts');
  let count = 0;
  await commitWrites(tx, async () => {
    const history = (await request<McpChange[] | undefined>(meta.get(historyKey))) ?? [];
    const keep: McpChange[] = [];
    for (const edit of history) {
      if (!selected.has(edit.requestId)) {
        keep.push(edit);
        continue;
      }
      const post = await request<Favorite | undefined>(store.get(edit.id));
      if (!post || post.deletedAt || post.trashedAt || post.updatedAt !== edit.revision) {
        keep.push(edit);
        continue;
      }
      const next = { ...post, updatedAt: nextDate(post.updatedAt) };
      if (edit.op === 'tags') next.tags = edit.tags!;
      else if (edit.op === 'append' || edit.op === 'replace') {
        const restored = edit.op === 'append' ? post.memo?.slice(0, edit.length) : edit.memo;
        if (restored) next.memo = restored;
        else delete next.memo;
      } else next.trashedAt = new Date().toISOString();
      await saveLocalChange(tx, next, memoBase(post));
      const previous = history.find((row) => row.id === post.id && row.revision === edit.before);
      if (previous) previous.revision = next.updatedAt;
      count++;
    }
    meta.put(keep, historyKey);
  });
  if (count) notify();
  return count;
}
