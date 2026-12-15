import { UserError } from './user-error';
import { fileLink } from './file-links';
import { uiText } from './i18n';
import { FILE_INPUT_LIMIT } from './local-file-formats';
import type { Bookmark } from './types';

// 端末内の検索・一覧表示に必要な情報だけを残す。本体、本文、読み取り権限は持たない。
export interface FileCache {
  name: string;
  size: number;
  sha256: string;
  thumbnail?: Blob;
  terms?: Uint32Array;
}

export const FILE_CACHE_WORDS = 65536;
export const FILE_TERMS_FORMAT = 0x54460001;
export const FILE_CACHE_MAX_EDGE = 512;
const thumbnailLimit = 200 * 1024;

export function cacheTarget(post: Bookmark): string | undefined {
  const link = fileLink(post.url);
  if (!link) return;
  if (link.provider !== 'local') return post.url;
  if (!post.file || !post.fileCloudUrl) return;
  const cloud = fileLink(post.fileCloudUrl);
  if (cloud && cloud.provider !== 'local') return post.fileCloudUrl;
}

function invalid(): never {
  throw new UserError(uiText('ファイル情報が正しくありません。', 'Invalid file details.'));
}

function checkThumbnail(blob: Blob) {
  if (
    !(blob instanceof Blob) ||
    !['image/webp', 'image/png'].includes(blob.type) ||
    !blob.size ||
    blob.size > thumbnailLimit
  )
    invalid();
}

// 項目を列挙して新しいオブジェクトにする。ビット列の前後に元のデータが残っていてもコピーしない。
export function readFileCache(value: FileCache): FileCache {
  if (!value || typeof value !== 'object') invalid();
  const { name, size, sha256, terms, thumbnail } = value;
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 255 ||
    name.trim() === '.' ||
    name.trim() === '..' ||
    /[\\/\p{Cc}\p{Bidi_Control}]/u.test(name) ||
    !Number.isSafeInteger(size) ||
    size < 0 ||
    size > FILE_INPUT_LIMIT ||
    typeof sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(sha256)
  )
    invalid();
  const result: FileCache = { name, size, sha256 };
  if (terms !== undefined) {
    if (!(terms instanceof Uint32Array)) invalid();
    const words = terms.length;
    if (
      words < 128 ||
      words > FILE_CACHE_WORDS ||
      (words & (words - 1)) !== 0 ||
      terms[0] !== FILE_TERMS_FORMAT
    )
      invalid();
    result.terms = new Uint32Array(terms);
  }
  if (thumbnail !== undefined) {
    checkThumbnail(thumbnail);
    result.thumbnail = thumbnail;
  }
  return result;
}

// 元の画像に付いたメタデータやファイル名を保存しない。デコード後の画素だけで作り直す。
export async function prepareFileCache(value: FileCache): Promise<FileCache> {
  const clean = readFileCache(value);
  if (!clean.thumbnail) return clean;

  const head = new Uint8Array(await clean.thumbnail.slice(0, 12).arrayBuffer());
  const header = String.fromCharCode(...head);
  const png = header.startsWith('\x89PNG\r\n\x1a\n');
  const webp = header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP';
  if (clean.thumbnail.type === 'image/png' ? !png : !webp) invalid();

  const bitmap = await createImageBitmap(clean.thumbnail);
  try {
    const { width, height } = bitmap;
    if (!width || !height || width > FILE_CACHE_MAX_EDGE || height > FILE_CACHE_MAX_EDGE) invalid();
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (!context) invalid();
    context.drawImage(bitmap, 0, 0);
    clean.thumbnail = await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 });
    checkThumbnail(clean.thumbnail);
    return clean;
  } finally {
    bitmap.close();
  }
}
