import { UserError } from './user-error';
import { readFileCache, type FileCache } from './file-cache';
import { fileType } from './file-links';
import { fileTerms } from './file-terms';
import { uiText } from './i18n';
import { checkLocalFileFormat, FILE_INPUT_LIMIT } from './local-file-formats';
import { pdfCover, pdfText, PDF_LIMIT } from './pdf-preview';

// 拡張子や入力側の MIME だけを信頼せず、表示に使う形式を先頭のバイト列から決める。
export async function previewType(blob: Blob) {
  const bytes = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  const starts = (...pattern: number[]) => pattern.every((byte, i) => byte === bytes[i]);
  const header = String.fromCharCode(...bytes);

  if (starts(137, 80, 78, 71, 13, 10, 26, 10)) return 'image/png';
  if (starts(255, 216, 255)) return 'image/jpeg';
  if (/^GIF8[79]a/.test(header)) return 'image/gif';
  if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') return 'image/webp';
  if (header.startsWith('%PDF-')) return 'application/pdf';
}

// ファイル名・サイズだけでは同じ内容と判断しない。元のバイト列は照合後に保持しない。
export async function identifyFile(file: File): Promise<FileCache> {
  if (file.size > FILE_INPUT_LIMIT)
    throw new UserError(
      uiText(
        '100 MiBを超えるファイルはリンクだけ登録できます。',
        'For files over 100 MiB, save just the link.',
      ),
    );
  await checkLocalFileFormat(file);
  const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const sha256 = Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
  return readFileCache({ name: file.name, size: file.size, sha256 });
}

async function imageCover(file: File) {
  const image = await createImageBitmap(file);
  try {
    // 小さい画像も元のバイト列をそのまま使わず、縮小して描き直す。
    const scale = Math.min(0.85, 480 / Math.max(image.width, image.height));
    const canvas = new OffscreenCanvas(
      Math.max(1, Math.round(image.width * scale)),
      Math.max(1, Math.round(image.height * scale)),
    );
    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await canvas.convertToBlob({ type: 'image/webp', quality: 0.78 });
  } finally {
    image.close();
  }
}

// 表紙と検索は独立して作る。暗号化されたPDFや未対応の形式でも名前で探せる。
export async function deriveFile(file: File, identity: FileCache, signal: AbortSignal): Promise<FileCache> {
  signal.throwIfAborted();
  const type = fileType(file.name);
  const mime = await previewType(file);
  let thumbnail: Blob | undefined;
  let text = '';
  if (type === 'pdf' && mime === 'application/pdf' && file.size <= PDF_LIMIT) {
    thumbnail = await pdfCover(file, signal).catch(() => undefined);
    signal.throwIfAborted();
    text = await pdfText(file, signal).catch(() => '');
  } else if (type === 'image' && mime?.startsWith('image/') && file.size <= PDF_LIMIT) {
    thumbnail = await imageCover(file).catch(() => undefined);
  } else if (!mime && (type === 'text' || /\.(csv|tsv)$/i.test(file.name))) {
    const prefix = await file.slice(0, 1024 * 1024).text();
    if (!prefix.includes('\0')) text = prefix.slice(0, 100_000).trim();
  }
  signal.throwIfAborted();
  const result = { ...identity };
  if (thumbnail && thumbnail.size <= 200 * 1024) result.thumbnail = thumbnail;
  if (text) result.terms = fileTerms(text);
  return result;
}
