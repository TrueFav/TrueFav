import { backupState } from '../lib/auto-backup';
import { fileSize } from '../lib/file-card';
import { currentLanguage, uiText } from '../lib/i18n';
import { usagePercent } from '../lib/storage-health';
import { backupSize, cardSizes, metadataSize, type DataSize } from '../lib/storage-size';
import { button, el } from './elements';
import { library } from './library-state';
import { checkStatus } from './storage-health';

const unavailable = () => uiText('確認できません', 'Unavailable');

function browserEstimate(estimate?: StorageEstimate) {
  const line = el('p', 'size-quota');
  const percent = usagePercent(estimate);
  if (percent === undefined) {
    line.textContent = uiText(
      'ブラウザの使用量と上限は不明です。',
      'Browser usage and quota are unavailable.',
    );
    return line;
  }
  line.textContent = uiText(
    'ブラウザの推定使用量　{0} / {1}（{2}%）',
    'Browser estimate · {0} of {1} used ({2}%)',
    fileSize(estimate!.usage!),
    fileSize(estimate!.quota!),
    percent,
  );
  return line;
}

export function storageSizePanel(quota?: { describe: (estimate?: StorageEstimate) => string; note: string }) {
  const section = el('section', 'storage-size');
  const heading = el('div', 'size-heading');
  const output = el('div', 'size-report');
  output.setAttribute('role', 'status');
  const measure = button(uiText('容量を調べる', 'Check storage'), 'button secondary small', () => void run());
  measure.id = 'check-storage-size';
  heading.append(el('h3', '', uiText('保存容量の内訳', 'Storage breakdown')), measure);
  section.append(heading, output);

  // タブを切り替えたり設定を閉じたりした後は、残りの読み取りを続けない。
  const active = () => section.isConnected && !!section.closest('dialog')?.open;
  async function run() {
    if (measure.disabled) return;
    measure.disabled = true;
    output.textContent = uiText('この端末のデータを集計中…', 'Checking data on this device…');
    try {
      const [local, articles, files, backups, estimate] = await Promise.all([
        library.loadFailed
          ? undefined
          : cardSizes(library.posts, library.trash, active).catch(() => undefined),
        metadataSize('articles', active, checkStatus).catch(() => undefined),
        metadataSize('files', active, checkStatus).catch(() => undefined),
        checkStatus(async () => backupSize(await backupState())),
        checkStatus(async () => navigator.storage?.estimate?.()),
      ]);
      if (!active()) return;
      const rows: [string, string, DataSize | undefined][] = [
        ['cards', uiText('カード・メモ（概算）', 'Cards and notes (estimate)'), local?.cards],
        ['images', uiText('添付画像', 'Attached images'), local?.images],
        ['articles', uiText('記事本文・索引', 'Article text and indexes'), articles],
        ['files', uiText('ファイルの表紙・検索情報', 'File covers and search data'), files],
        ['backups', uiText('自動バックアップ', 'Automatic backups'), backups],
      ];
      const list = el('dl', 'size-list');
      const total = rows.reduce((sum, [, , item]) => sum + (item?.bytes ?? 0), 0);
      for (const [key, label, item] of rows) {
        const row = el('div');
        row.dataset.size = key;
        const name = el('dt', '', label);
        const value = el('dd');
        if (item) {
          name.append(el('small', '', ' · ' + item.count.toLocaleString(currentLanguage())));
          value.textContent = fileSize(item.bytes);
          const bar = el('progress');
          bar.setAttribute('aria-hidden', 'true');
          bar.max = total || 1;
          bar.value = item.bytes;
          row.append(name, value, bar);
        } else {
          value.textContent = unavailable();
          row.append(name, value);
        }
        list.append(row);
      }
      output.replaceChildren(
        quota ? el('p', 'size-quota', quota.describe(estimate)) : browserEstimate(estimate),
        list,
        el(
          'p',
          'size-note',
          quota?.note ??
            uiText(
              'ゴミ箱を含みます。カードは添付を除くJSON換算、ほかは保存時のデータ量です。棒は集計できた項目の割合で、ブラウザの使用量にはキャッシュなども含まれます。',
              'Includes Trash. Cards are estimated as JSON without attachments. Other sizes use recorded bytes. Bars show shares of the items measured. Browser usage also includes caches and other data.',
            ),
        ),
      );
    } catch {
      output.textContent = unavailable();
    } finally {
      measure.disabled = false;
    }
  }
  return section;
}
