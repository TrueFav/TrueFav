import { remoteCardThumbnails, type ThumbnailAccess } from './card-thumbnails';
import type { Favorite } from './types';

export class ReadingImageError extends Error {
  constructor(readonly reason: 'size' | 'format' | 'unavailable' | 'network' | 'timeout') {
    super(reason);
  }
}

const inputLimit = 4 * 1024 * 1024;

// 表示可能でも、画像としての読み取りを許可しない配信元からは保存できない。
// 画像候補を再計算して、画面で案内した配信元以外にも予備の候補にも接続しない。
export async function fetchReadingImage(
  card: Favorite,
  access: ThumbnailAccess,
  url: string,
  signal: AbortSignal,
) {
  if (signal.aborted || !url || url !== remoteCardThumbnails(card, access)[0])
    throw new ReadingImageError('unavailable');
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal.addEventListener('abort', stop, { once: true });
  const timeout = setTimeout(stop, 10_000);
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  try {
    const response = await fetch(url, {
      mode: 'cors',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok || response.redirected || !response.body) throw new ReadingImageError('unavailable');
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (!type || !/^image\/(?:jpeg|png|webp|gif|avif|bmp)$/.test(type)) throw new ReadingImageError('format');
    if (Number(response.headers.get('content-length')) > inputLimit) throw new ReadingImageError('size');
    const reader = response.body.getReader();
    let size = 0;
    try {
      while (!controller.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) return new File(chunks, 'preview', { type });
        size += value.byteLength;
        if (size > inputLimit) throw new ReadingImageError('size');
        chunks.push(new Uint8Array(value));
      }
      throw new ReadingImageError('timeout');
    } finally {
      void reader.cancel().catch(() => {});
    }
  } catch (error) {
    if (error instanceof ReadingImageError) throw error;
    throw new ReadingImageError(controller.signal.aborted ? 'timeout' : 'network');
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', stop);
    stop();
  }
}
