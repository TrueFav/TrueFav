import { getMeta, setMeta } from './repository';
import type { ArticleVersion } from './repository';
import type { Favorite } from './types';
import { openedProfile } from './profile-context';
import { backupSummary, rememberProfileBackup } from './profile-backup';

// 保存先のパス、カードの本文、権限は記録しない。直近の書き込みに実際に含まれた版だけを使う。
export const fileReceiptKey = 'truefav:backup-file-receipt';
export const downloadAttemptKey = 'truefav:backup-download-started';
type Version = [id: string, updatedAt: string, digest: string | null];
export interface FileReceipt {
  at: number;
  source: 'folder' | 'html' | 'jsonl' | 'tfbackup';
  encrypted?: boolean;
  versions: Version[];
}

export function trackFile(source: FileReceipt['source'], folderEncrypted?: boolean) {
  const versions: Version[] = [];
  return {
    record(id: string, updatedAt: string, digest?: string | null) {
      versions.push([id, updatedAt, digest ?? null]);
    },
    // 閉じた後の記録に失敗しても、実際のファイル書き出しを失敗扱いしない。
    async completed() {
      const receipt: FileReceipt = { at: Date.now(), source, versions };
      if (source === 'folder') receipt.encrypted = folderEncrypted;
      await setMeta(fileReceiptKey, receipt).catch(() => {});
      const profile = openedProfile();
      if (profile) await rememberProfileBackup(profile.id, backupSummary(receipt)).catch(() => {});
    },
  };
}

export async function fileRecords() {
  const [receipt, download] = await Promise.all([
    getMeta<FileReceipt>(fileReceiptKey),
    getMeta<number>(downloadAttemptKey),
  ]);
  return { receipt, download };
}

export async function noteDownload() {
  // a.download ではキャンセルや書き込み完了を判定できない。
  const download = Date.now();
  await setMeta(downloadAttemptKey, download).catch(() => {});
  const profile = openedProfile();
  if (profile) await rememberProfileBackup(profile.id, { download }).catch(() => {});
}

// 表示中のカードと取得済み記事本文の組を1件と数える。時刻の前後だけで保護済みとみなさない。
export function countUnconfirmed(
  posts: Pick<Favorite, 'id' | 'updatedAt'>[],
  articles: Map<string, ArticleVersion>,
  pending: Set<IDBValidKey>,
  account?: string,
  receipt?: FileReceipt,
) {
  const exported = new Map(receipt?.versions.map((row) => [row[0], row]));
  let missing = 0;
  for (const { id, updatedAt } of posts) {
    const body = articles.get(id);
    const file = exported.get(id);
    if (file && file[1] === updatedAt && file[2] === (body?.digest ?? null)) continue;
    if (
      account &&
      !pending.has(id) &&
      (!body || (body.confirmed?.account === account && body.confirmed.etag))
    )
      continue;
    missing++;
  }
  return missing;
}
