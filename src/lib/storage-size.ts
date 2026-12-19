import type { ArticleIndex } from './article-search';
import { attachmentSummary } from './attachment-summary';
import type { BackupState } from './auto-backup';
import type { FileCache } from './file-cache';
import { request } from './indexed-db';
import { handoffTransaction } from './repository';
import type { Favorite } from './types';

export interface DataSize {
  count: number;
  bytes: number;
}

function bytes(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid size');
  return value;
}

// 一覧では添付を別に保持している。編集中などで添付の実体がある場合も二重に数えない。
// 全体の JSON や画像のコピーを作らず、一定時間ごとに画面の操作に戻す。
export async function cardSizes(
  posts: readonly Favorite[],
  trash: readonly Favorite[],
  active: () => boolean,
) {
  const cards = { count: 0, bytes: 0 };
  const images = { count: 0, bytes: 0 };
  const encoder = new TextEncoder();
  let start = performance.now();
  for (const list of [posts, trash]) {
    for (const post of list) {
      if (post.deletedAt) continue;
      if (performance.now() - start > 8) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        start = performance.now();
      }
      if (!active()) return;
      const summary = attachmentSummary(post);
      if (summary) {
        images.count += summary.count;
        // 保存形式は ASCII の Base64。実際の保存文字列を数え、画像は復号しない。
        images.bytes += bytes(summary.bytes);
      }
      const row = post.attachments ? { ...post, attachments: undefined } : post;
      cards.count++;
      cards.bytes += encoder.encode(JSON.stringify(row)).byteLength;
    }
  }
  return { cards, images };
}

// ブラウザに保存した各世代の Blob.size の記録だけを使う。外部フォルダーの複製は対象外。
export function backupSize({ history }: Pick<BackupState, 'history'>): DataSize {
  return { count: history.length, bytes: history.reduce((sum, point) => sum + bytes(point.size), 0) };
}

// 本文や元のファイルは開かない。記事の索引には保存時の本文（圧縮後）と索引のバイト数がある。
// 一覧にないゴミ箱の本文も含め、ファイルの表紙や検索データは小分けに読む。
const categories = {
  articles: {
    prefix: 'article-index:',
    limit: 128,
    size: (row: ArticleIndex) => bytes(row.bytes),
  },
  files: {
    prefix: 'file-cache:',
    limit: 8,
    size: (row: FileCache) =>
      (row.thumbnail ? bytes(row.thumbnail.size) : 0) + (row.terms ? bytes(row.terms.byteLength) : 0),
  },
};

export async function metadataSize(
  category: keyof typeof categories,
  active: () => boolean,
  check: <T>(read: () => Promise<T>) => Promise<T | undefined>,
): Promise<DataSize | undefined> {
  const { prefix, limit, size } = categories[category];
  const result = { count: 0, bytes: 0 };
  let range = IDBKeyRange.bound(prefix, prefix + '\uffff');
  while (active()) {
    // 応答待ちの上限は全件ではなく1回の読み取りに適用する。
    const page = await check(async () => {
      const store = (await handoffTransaction('readonly')).objectStore('meta');
      const [rows, keys] = await Promise.all([
        request(store.getAll(range, limit)),
        request(store.getAllKeys(range, limit)),
      ]);
      for (const row of rows) {
        result.bytes += size(row);
        result.count++;
      }
      return { last: keys.at(-1), more: keys.length === limit };
    });
    if (!page) return;
    if (!page.more) return result;
    range = IDBKeyRange.bound(page.last!, range.upper, true);
  }
}
