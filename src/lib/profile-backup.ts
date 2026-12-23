import type { FileReceipt } from './backup-record';
import { commitWrites, request } from './indexed-db';
import { mainDatabase } from './profile-context';

// ロック中の一覧でも表示する、端末内だけの控え。カードIDやファイル名は含めない。
// 書き込みを確認できたバックアップと、開始しか分からないダウンロードは区別する。
export interface ProfileBackup {
  automatic?: { at: number; encrypted: boolean } | null;
  file?: { at: number; encrypted?: boolean };
  download?: number;
}

export function backupSummary(receipt?: FileReceipt, download?: number): ProfileBackup {
  if (!receipt) return { download };
  const { at, source } = receipt;
  // 旧版のフォルダー保存では暗号化の有無が記録されていない。
  const encrypted = source === 'folder' ? receipt.encrypted : source === 'tfbackup';
  return { file: { at, encrypted }, download: download && download > at ? download : undefined };
}

const badgeKey = (id: string) => 'truefav:profile-backup:' + id;

export async function savedProfileBackup(id: string): Promise<ProfileBackup> {
  const store = (await mainDatabase()).transaction('meta').objectStore('meta');
  return (await request(store.get(badgeKey(id)))) ?? {};
}

export async function rememberProfileBackup(id: string, summary: ProfileBackup) {
  if (!summary.file && !summary.download && summary.automatic === undefined) return;
  const tx = (await mainDatabase()).transaction('meta', 'readwrite');
  await commitWrites(tx, async () => {
    const key = badgeKey(id);
    const store = tx.objectStore('meta');
    const previous: ProfileBackup = (await request(store.get(key))) ?? {};
    const { file, download, automatic } = summary;
    if (automatic === null) delete previous.automatic;
    else if (automatic) previous.automatic = { at: automatic.at, encrypted: automatic.encrypted };
    if (file && (!previous.file || file.at > previous.file.at))
      previous.file = { at: file.at, encrypted: file.encrypted };
    if (download && download > (previous.download ?? 0)) previous.download = download;
    if ((previous.download ?? 0) <= (previous.file?.at ?? 0)) delete previous.download;
    store.put(previous, key);
  });
}
