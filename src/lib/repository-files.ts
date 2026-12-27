import { UserError } from './user-error';
import { commitWrites, request } from './indexed-db';
import { uiText } from './i18n';
import type { Bookmark, Favorite, LocalFileInfo } from './types';
import { libraryDatabase as db } from './profile-context';
import type { Attachments } from './attachments';
import { attachmentSummary } from './attachment-summary';
import { localFileSource, sameFileInfo, type StoredLocalFile } from './local-files';
import { cacheTarget, prepareFileCache, type FileCache } from './file-cache';
import { dropFileCache, getFileCache, localFileKey, matchingFile, putFileCache } from './local-file-index';
import { backupState } from './recovery-store';
import type { ExportRecord } from './mcp-export';
import { getMeta, notify } from './repository-state';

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
