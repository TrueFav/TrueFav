import { UserError } from './user-error';
import { transferFormats } from '../integrations/formats';
import type { TransferFormat } from '../integrations/formats/format';
import { uiText } from './i18n';
import { bookmarkId } from './bookmark';
import type { Favorite } from './types';
import { normalizePost } from './validation';
import { importPost } from './repository';

// カードの入出力ではファイル全体を読み込む。大きなバックアップは backup.ts で JSONL を順に読む。
export const IMPORT_CHAR_LIMIT = 25_000_000;
export const IMPORT_ROW_LIMIT = 50_000;

export function createTransfer(registry: readonly TransferFormat[]) {
  // 復元・移行専用の形式と拡張子が重なっても、書き出しと取り込みで別の形式を選ばない。
  const formats = registry.filter(
    ({ extension }, index) =>
      !['jsonl', 'html', 'htm', 'enex'].includes(extension) &&
      /^[a-z0-9]+$/.test(extension) &&
      registry.findIndex((format) => format.extension === extension) === index,
  );

  function findFormat(extension: string) {
    const format = formats.find((format) => format.extension === extension);
    if (!format)
      throw new UserError(uiText('このファイル形式には対応していません。', 'Unsupported file format.'));
    return format;
  }

  function formatForFile(name: string) {
    const dot = name.lastIndexOf('.');
    return findFormat(dot < 0 ? '' : name.slice(dot + 1).toLowerCase());
  }

  function exportData(posts: readonly Favorite[], extension: string) {
    const active = posts.filter((post) => !post.deletedAt && !post.trashedAt);
    return findFormat(extension).encode(active);
  }

  function parseImport(text: string, extension: string) {
    const format = findFormat(extension);
    if (text.length > IMPORT_CHAR_LIMIT)
      throw new UserError(
        uiText(
          '1回の取り込みは2,500万文字までです。大きなデータの移行にはJSONLをお使いください。',
          'Import up to 25 million characters at a time. Use JSONL for larger backups.',
        ),
      );

    const rows = format.decode(text);
    if (rows.length > IMPORT_ROW_LIMIT)
      throw new UserError(
        uiText('1回の取り込みは50,000件までです。', 'Import up to 50,000 items at a time.'),
      );

    // どの形式も同じ検査を行い、読み込めなかった件数をまとめる。
    let skipped = 0;
    const posts: Favorite[] = [];
    for (const row of rows) {
      try {
        posts.push(normalizePost(row));
      } catch {
        skipped++;
      }
    }

    return { posts, skipped };
  }

  async function importData(text: string, format: string): Promise<{ imported: number; skipped: number }> {
    const result = parseImport(text, format);
    let imported = 0,
      skipped = result.skipped;

    // ページの ID は URL から決まる。別の URL の ID が混じった行は保存しない。
    for (const p of result.posts) {
      if (p.kind === 'bookmark' && (await bookmarkId(p.url)) !== p.id) {
        skipped++;
        continue;
      }

      if (await importPost(p)) imported++;
      else skipped++;
    }

    return { imported, skipped };
  }

  return { formats, formatForFile, exportData, parseImport, importData };
}

export const cardTransfer = createTransfer(transferFormats);
export const { parseImport, importData } = cardTransfer;

// 従来の呼び出し方も残し、書き出しには登録中の形式を使う。
export function exportJSON(posts: Favorite[]): string {
  return cardTransfer.exportData(posts, 'json');
}

export function exportCSV(posts: Favorite[]): string {
  return cardTransfer.exportData(posts, 'csv');
}
