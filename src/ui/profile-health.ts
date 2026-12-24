import { openedProfile } from '../lib/profile-context';
import { fileRecords } from '../lib/backup-record';
import { currentLanguage, uiText } from '../lib/i18n';
import { measureProfileSync } from '../lib/profile-measure';
import {
  backupSummary,
  rememberProfileBackup,
  savedProfileBackup,
  type ProfileBackup,
} from '../lib/profile-backup';
import type { Profile } from '../lib/profiles';
import { profileSyncLimit, profileUsageLevel } from '../lib/profile-usage';
import { backupState } from '../lib/recovery-store';
import { toast } from './dialogs';
import { el } from './elements';

import { backupStamp } from './backup-age';
const stamp = (time: number) =>
  new Date(time).toLocaleString(currentLanguage(), { dateStyle: 'medium', timeStyle: 'short' });

function encryption(encrypted?: boolean) {
  if (encrypted === undefined) return uiText('暗号化の記録なし', 'Encryption unknown');
  return encrypted ? uiText('暗号化済み', 'Encrypted') : uiText('暗号化なし', 'Unencrypted');
}

function lines(summary: ProfileBackup) {
  const result: HTMLElement[] = [];
  const { file, download } = summary;
  if (file)
    result.push(
      el(
        'small',
        'profile-caption',
        uiText(
          '最終バックアップ（ファイル） {0} · {1}',
          'Last backup file · {0} · {1}',
          backupStamp(file.at),
          encryption(file.encrypted),
        ),
      ),
    );
  if (download)
    result.push(
      el(
        'small',
        'profile-backup-warning',
        uiText(
          'ダウンロード開始　{0}。完了は確認できないため、保存先をご確認ください。',
          'Download started · {0}. Check your downloads to confirm it finished.',
          stamp(download),
        ),
      ),
    );
  return result;
}

async function currentFiles() {
  const { receipt, download } = await fileRecords();
  return backupSummary(receipt, download);
}

// 旧版で保存した控えは、本人が各一覧を開いた後に日時と暗号化の有無だけを反映する。
export async function recoverBackupSummary(id: string) {
  const existing = await savedProfileBackup(id);
  if (!existing.file) await rememberProfileBackup(id, await currentFiles());
}

export function profileBackups(profile?: Profile) {
  const box = el('div', 'profile-backups');
  box.setAttribute('role', 'status');
  async function read() {
    const id = profile?.descriptor.id;
    const [files, auto] = await Promise.all([
      id ? savedProfileBackup(id) : currentFiles(),
      id === openedProfile()?.id ? backupState() : undefined,
    ]);
    const latest = auto ? auto.history[0] : files.automatic;
    if (!files.file && !latest && !files.download)
      box.append(
        el(
          'small',
          'profile-backup-warning',
          uiText(
            'バックアップ（同期とは別）　この端末には記録がありません',
            'Backup (separate from sync) · No record on this device',
          ),
        ),
      );
    // ダウンロード開始には完了記録がない。ブラウザ内の自動保存だけなら消去時の注意を添える。
    if (!files.file) {
      box.classList.add('profile-needs-copy');
      if (latest)
        box.append(
          el(
            'small',
            'profile-backup-warning',
            uiText(
              '確認できたのはブラウザ内の控えだけです。別の場所にも書き出してください。',
              'Only a browser backup is confirmed. Export a copy elsewhere.',
            ),
          ),
        );
    }
    box.append(...lines(files));
    if (latest)
      box.append(
        el(
          'small',
          'profile-caption',
          uiText(
            '最終自動バックアップ（ブラウザ内） {0} · {1}',
            'Last automatic backup in this browser · {0} · {1}',
            backupStamp(latest.at),
            encryption(!!latest.encrypted),
          ),
        ),
      );
  }
  void read().catch(() => {
    box.textContent = uiText('バックアップの記録を確認できません', 'Backup records unavailable');
  });
  return box;
}

function usageWarning() {
  return uiText(
    '同期ファイルが上限の80%に達しています。バックアップ後に添付画像などを整理してください。',
    'The sync file has reached 80% of the limit. Back up the profile before reducing attachments.',
  );
}

// 連続編集中は、初めて警告域に入ったときだけ通知する。
let warned = false;
export function warnOnProfileSize(bytes: number) {
  const level = profileUsageLevel(bytes);
  if (!warned && level === 'near') toast(usageWarning());
  warned = level !== 'normal';
}

function formatUsage(bytes: number) {
  if (bytes < 1024 * 1024) return Math.ceil(bytes / 1024) + ' KiB';
  return (bytes / 1024 ** 2).toLocaleString(currentLanguage(), { maximumFractionDigits: 2 }) + ' MiB';
}

// 一覧の詳細を開いたときだけ、未送信分と本文を含めて現在の端末から送るサイズを求める。
export function profileCapacity(profile: Profile) {
  const box = el('div', 'profile-capacity');
  box.setAttribute('role', 'status');
  const text = el('p', 'profile-caption', uiText('同期サイズを確認中…', 'Checking sync size…'));
  box.append(text);
  async function measure() {
    const bytes = await measureProfileSync(profile, () => box.isConnected);
    if (!box.isConnected) return;
    const level = profileUsageLevel(bytes);
    text.textContent = uiText(
      'この端末から同期するファイルのサイズ　{0} / {1}',
      'Sync file for this device · {0} / {1}',
      formatUsage(bytes),
      formatUsage(profileSyncLimit),
    );
    const meter = el('meter');
    meter.max = profileSyncLimit;
    meter.value = bytes;
    meter.setAttribute('aria-label', text.textContent);
    box.dataset.level = level;
    box.append(meter);
    if (level !== 'normal')
      box.append(
        el(
          'p',
          'profile-warning',
          level === 'near'
            ? usageWarning()
            : uiText(
                '同期用ファイルが64 MiBを超えました。変更は端末に残っています。バックアップを取り、添付画像などを減らしてください。',
                'The sync file exceeds 64 MiB. Changes remain on this device. Back up the library before reducing attachments.',
              ),
        ),
      );
  }
  void measure().catch(() => {
    text.textContent = uiText('同期サイズを確認できません', 'Sync size unavailable');
  });
  return box;
}
