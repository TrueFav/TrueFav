import type { PDFDocumentProxy, PDFDocumentLoadingTask } from 'pdfjs-dist';

// 原本の参照・もう一度開くための権限は扱わない。呼び出し側から受け取ったデータだけを読む。
export const PDF_LIMIT = 16 * 1024 * 1024;
const maxText = 100_000;
const maxPages = 30;

function asset(worker: boolean) {
  const path = import.meta.env?.DEV
    ? './node_modules/pdfjs-dist/legacy/build/' + (worker ? 'pdf.worker.min.mjs' : 'pdf.min.mjs')
    : './assets/' + (worker ? 'pdf-worker.js' : 'pdf-reader.js');
  return new URL(path, document.baseURI).href;
}

// 表紙生成と本文検索を合わせて1件ずつ処理する。キャンセル済みの要求はファイルを読まずに飛ばす。
let ready = Promise.resolve();
function withPdf<T>(blob: Blob, signal: AbortSignal | undefined, use: (doc: PDFDocumentProxy) => Promise<T>) {
  const job = ready.then(async () => {
    signal?.throwIfAborted();
    if (blob.size > PDF_LIMIT || (await blob.slice(0, 5).text()) !== '%PDF-')
      throw new Error('Unsupported PDF');

    const library: typeof import('pdfjs-dist') = await import(/* @vite-ignore */ asset(false));
    signal?.throwIfAborted();
    const data = new Uint8Array(await blob.arrayBuffer());
    signal?.throwIfAborted();
    return processDocument(library, data, signal, use);
  });
  ready = job.then(
    () => {},
    () => {},
  );
  return job;
}

async function processDocument<T>(
  library: typeof import('pdfjs-dist'),
  data: Uint8Array,
  signal: AbortSignal | undefined,
  use: (doc: PDFDocumentProxy) => Promise<T>,
) {
  // タイムアウトや壊れた文書の影響を次のPDFに持ち越さないよう、専用のワーカーを終了できるようにする。
  const port = new Worker(asset(true), { type: 'module' });
  const worker = library.PDFWorker.create({ port, verbosity: 0 });
  let task: PDFDocumentLoadingTask | undefined;
  let interrupt!: (reason: Error) => void;
  const interrupted = new Promise<never>((_, reject) => {
    interrupt = reject;
  });
  const cancel = () => interrupt(new DOMException('PDF processing stopped', 'AbortError'));
  const timer = setTimeout(cancel, 15_000);
  signal?.addEventListener('abort', cancel, { once: true });
  port.addEventListener('error', cancel, { once: true });

  try {
    task = library.getDocument({
      worker,
      data,
      enableXfa: false,
      useWasm: false,
      useWorkerFetch: false,
      disableWorkerRendering: true,
      maxImageSize: 16_000_000,
      canvasMaxAreaInBytes: 32 * 1024 * 1024,
      verbosity: 0,
    });
    // パスワードの入力やリンク・注釈の操作は通常のPDFビューアに任せる。
    return await Promise.race([task.promise.then(use), interrupted]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
    port.removeEventListener('error', cancel);
    // 通常はPDF.jsにフォントや描画用オブジェクトを解放させる。
    // ワーカーが応答しなくなった場合も、次の文書まで止めない。
    if (task) {
      const deadline = new Promise<void>((resolve) => setTimeout(resolve, 350));
      await Promise.race([task.destroy().catch(() => {}), deadline]);
    }
    worker.destroy();
    port.terminate();
  }
}

// 表紙は表示用にだけ作る。カードの添付画像にすると同期やバックアップの対象になってしまう。
export function pdfCover(blob: Blob, signal?: AbortSignal) {
  return withPdf(blob, signal, async (doc) => {
    const page = await doc.getPage(1);
    const original = page.getViewport({ scale: 1 });
    const scale = 511 / Math.max(original.width, original.height);
    const viewport = page.getViewport({ scale });
    if (![viewport.width, viewport.height].every((n) => n > 0 && n <= 512))
      throw new Error('Invalid page size');

    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const drawing = page.render({ canvas, viewport, annotationMode: 0 });
    const cancel = () => drawing.cancel();
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      await drawing.promise;
      return await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (image) => (image ? resolve(image) : reject(new Error('No PDF cover'))),
          'image/webp',
          0.86,
        );
      });
    } finally {
      signal?.removeEventListener('abort', cancel);
      canvas.width = canvas.height = 0;
      page.cleanup();
    }
  });
}

export function pdfText(blob: Blob, signal?: AbortSignal): Promise<string> {
  return withPdf(blob, signal, async (doc) => {
    let text = '';
    for (let number = 1; number <= Math.min(maxPages, doc.numPages) && text.length < maxText; number++) {
      signal?.throwIfAborted();
      const page = await doc.getPage(number);
      const reader = page.streamTextContent().getReader();
      try {
        while (text.length < maxText) {
          signal?.throwIfAborted();
          const { value, done } = await reader.read();
          if (done) break;
          for (const item of value.items) {
            if (typeof item.str !== 'string') continue;
            text += item.str.slice(0, maxText - text.length);
            if (item.hasEOL) text += '\n';
            if (text.length >= maxText) break;
          }
        }
      } finally {
        void reader.cancel().catch(() => {});
        page.cleanup();
      }
      text += '\n';
    }
    return text.slice(0, maxText).trim();
  });
}
