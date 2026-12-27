import { previewType } from '../lib/file-derivatives';
import { loadFileCache } from '../lib/client';
import { dropboxReferenceId, fileType } from '../lib/file-links';
import { uiText } from '../lib/i18n';
import { pdfCover, PDF_LIMIT } from '../lib/pdf-preview';
import type { Bookmark } from '../lib/types';
import { el, icon } from './elements';

function imagePreview(blob: Blob, mime: string, name: string) {
  const image = el('img');
  image.alt = name;
  image.decoding = 'async';
  const url = URL.createObjectURL(blob.slice(0, blob.size, mime));
  const release = () => URL.revokeObjectURL(url);
  image.addEventListener('load', release, { once: true });
  image.addEventListener('error', release, { once: true });
  image.src = url;
  return image;
}

// 一覧が読むのはこの端末で生成した小さな表紙だけ。元のファイルやクラウドへはアクセスしない。
const pending = new WeakMap<Element, () => void>();
let observer: IntersectionObserver | undefined;

export function addFileThumbnail(card: HTMLElement, post: Bookmark, url?: string) {
  if (typeof IntersectionObserver === 'undefined') return;
  // 詳細画面を開くボタンの中では、リンクを重ねず表紙だけを置く。
  const area = url && !dropboxReferenceId(url) ? el('a', 'file-thumbnail') : el('span', 'file-thumbnail');
  if (url && area instanceof HTMLAnchorElement) {
    area.href = url;
    area.target = '_blank';
    area.rel = 'noopener noreferrer';
    area.setAttribute('aria-label', uiText('ファイルを開く', 'Open file'));
  }
  card.append(area);

  observer ??= new IntersectionObserver(
    (entries, self) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        self.unobserve(entry.target);
        pending.get(entry.target)?.();
      }
    },
    { rootMargin: '200px' },
  );

  let displayed: string | undefined;
  let revision = 0;
  const show = async () => {
    if (!area.isConnected || card.closest('[data-layout="compact"]')) return;
    const request = ++revision;
    const cache = await loadFileCache(post).catch(() => undefined);
    if (revision !== request || !area.isConnected) return;
    if (!cache?.thumbnail) {
      if (displayed) area.replaceChildren();
      area.classList.remove('pdf-thumbnail');
      displayed = undefined;
      return;
    }
    if (displayed === cache.sha256) return;
    displayed = cache.sha256;
    area.classList.toggle('pdf-thumbnail', fileType(cache.name) === 'pdf');
    const image = imagePreview(cache.thumbnail, cache.thumbnail.type, cache.name);
    image.addEventListener(
      'error',
      () => {
        if (image.parentElement !== area) return;
        displayed = undefined;
        image.remove();
      },
      { once: true },
    );
    area.replaceChildren(image);
  };
  pending.set(card, () => void show());
  observer.observe(card);
}

// 表紙だけの追加・削除ではカードの更新日時が変わらない。画面に近いものだけ端末内で再確認する。
export function refreshFileThumbnail(card: HTMLElement) {
  if (pending.has(card)) observer?.observe(card);
}

export function releaseFileThumbnails(root: HTMLElement) {
  if (!observer) return;
  if (pending.delete(root)) observer.unobserve(root);
  for (const card of root.querySelectorAll('.file-card')) {
    observer.unobserve(card);
    pending.delete(card);
  }
}

export async function previewFile(blob: Blob, name: string, target: HTMLElement, box: HTMLDialogElement) {
  const type = await previewType(blob);
  if (!box.open) return;
  const unavailable = () =>
    target.replaceChildren(
      el(
        'p',
        'field-hint',
        uiText('この形式はダウンロードして開いてください。', 'Download this file to open it.'),
      ),
    );

  if (type?.startsWith('image/') && fileType(name) === 'image') {
    const image = imagePreview(blob, type, name);
    image.addEventListener('error', unavailable, { once: true });
    target.replaceChildren(image);
    return;
  }

  if (type === 'application/pdf' && fileType(name) === 'pdf') {
    // ブラウザ内蔵のPDFビューアに渡す。URLはこのダイアログを閉じたときに解放する。
    const url = URL.createObjectURL(blob.slice(0, blob.size, type));
    box.addEventListener('close', () => URL.revokeObjectURL(url), { once: true });
    const open = el('a', 'button secondary file-pdf-open', uiText('PDFを開く', 'Open PDF'));
    open.href = url;
    open.target = '_blank';
    open.rel = 'noopener noreferrer';
    open.append(icon('external'));
    target.replaceChildren(open);
    // 原本を参照している場合も、利用者が読み込んだ後に限って先頭ページを表示できる。
    if (blob.size <= PDF_LIMIT) {
      const controller = new AbortController();
      box.addEventListener('close', () => controller.abort(), { once: true });
      const cover = await pdfCover(blob, controller.signal).catch(() => undefined);
      if (cover && box.open) {
        const image = imagePreview(cover, cover.type, name);
        image.classList.add('pdf-cover');
        target.prepend(image);
      }
    }
    return;
  }

  // HTMLもプレーンテキストとして表示する。全文を一覧や同期用のカードに複製しない。
  if (fileType(name) === 'text' || /\.(?:csv|tsv)$/i.test(name)) {
    const limit = 64 * 1024;
    const text = await blob.slice(0, limit).text();
    if (!box.open) return;
    if (text.includes('\0')) return unavailable();
    const body = el('pre', 'file-text-preview', text);
    body.tabIndex = 0;
    target.replaceChildren(body);
    if (blob.size > limit)
      target.append(el('p', 'field-hint', uiText('冒頭の64 KiBを表示中', 'Showing the first 64 KiB')));
    return;
  }
  unavailable();
}
