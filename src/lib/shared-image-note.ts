import { MAX_IMAGES } from './attachments';
import { bookmarkId } from './bookmark';
import { noteUrl } from './note-url';
import type { Bookmark } from './types';
import { normalizePost } from './validation';

// 共有を受け付けた端末が発行した UUID と時刻を、再試行しても同じ値で渡す。
// 画像は既存の圧縮処理を通した静止 WebP。元のファイル名やOCRは引き継がない。
export interface ImageReceipt {
  receiptId: string;
  receivedAt: string;
  images: readonly string[];
  title?: string;
  memo?: string;
  tags?: string[];
}

// 通常の単独メモとして作り、呼び出し側では追加専用の importPost に一度に渡す。
// 端末用のデータを展開したり、空本文を許す新形式を作ったりしない。
export async function prepareSharedImageNote(receipt: ImageReceipt): Promise<Bookmark> {
  const url = noteUrl(receipt.receiptId);
  const { images, memo } = receipt;
  if (
    !url ||
    !Array.isArray(images) ||
    !images.length ||
    images.length > MAX_IMAGES ||
    (memo !== undefined && typeof memo !== 'string')
  ) {
    throw new Error('Invalid image receipt');
  }
  const files = Array.from(images, (data, i) => ({ data, source: 'image-' + (i + 1) + '.webp' }));
  const refs = files.map(({ source }) => '![](' + source + ')').join('\n\n');
  const note = normalizePost({
    kind: 'bookmark',
    id: await bookmarkId(url),
    url,
    title: receipt.title,
    memo: memo?.trim() ? refs + '\n\n' + memo : refs,
    tags: receipt.tags,
    savedAt: receipt.receivedAt,
    updatedAt: receipt.receivedAt,
    attachments: { images: files, cover: 0 },
  });
  if (note.kind !== 'bookmark' || !note.attachments) throw new Error('Invalid image note');
  return note;
}
