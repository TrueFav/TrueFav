import { encode } from '@stacksjs/ts-webp';
import { canvasWebP } from '../lib/canvas-webp';
import { attachmentTotal, linkedImageHint, manualImageLabel, xImageLabel } from '../lib/attachment-labels';
import { uiText } from '../lib/i18n';
import { UserError, userErrorMessage } from '../lib/user-error';
import {
  imageSrc,
  MAX_AVATAR_BYTES,
  MAX_AVATAR_EDGE,
  MAX_BYTES,
  MAX_EDGE,
  MAX_IMAGES,
  normalizeAttachments,
  validateAvatarImage,
  type AttachedImage,
  type Attachments,
} from '../lib/attachments';

const formats = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/bmp'];

function formatError() {
  return new UserError(
    uiText(
      '読み込める画像ファイルを選んでください（JPEG、PNG、WebP、GIF、AVIF、BMP）。',
      'Choose a readable image file (JPEG, PNG, WebP, GIF, AVIF or BMP).',
    ),
  );
}

export async function prepareImage(file: File): Promise<AttachedImage> {
  const image = await convertImage(file, 'attachment');
  normalizeAttachments({ images: [image] });
  return image;
}

// アイコンは添付画像の一覧に加えず、投稿者欄だけで使う。
export async function avatarFromFile(file: File): Promise<string> {
  const image = await convertImage(file, 'avatar');
  return validateAvatarImage(imageSrc(image));
}

function conversionError() {
  return new UserError(
    uiText(
      'このブラウザで画像を変換できませんでした。編集中の内容を保存し、ページを開き直してお試しください。',
      'Couldn’t convert the image in this browser. Save your edits and reload the page to try again.',
    ),
  );
}

async function nativeWebP(canvas: HTMLCanvasElement, quality: number) {
  if (typeof canvas.toBlob !== 'function') return;
  try {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', quality / 100),
    );
    if (blob?.type === 'image/webp' && blob.size) return canvasWebP(new Uint8Array(await blob.arrayBuffer()));
  } catch (error) {
    // 変換形式のエラーだけ再試行する。ブラウザが画素へのアクセスを拒否した場合は終了する。
    if (!(error instanceof DOMException && ['NotSupportedError', 'EncodingError'].includes(error.name)))
      throw conversionError();
  }
}

// WebPを表示できても、Canvasからの書き出しはPNGになるブラウザがある。
// 同期・復元で使う形式は変えず、描き直した画素だけを端末内でWebPに変換する。
function encodePixels(ctx: CanvasRenderingContext2D, quality: number) {
  const { width, height } = ctx.canvas;
  try {
    const pixels = ctx.getImageData(0, 0, width, height).data;
    const data = new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength);
    return encode({ width, height, data }, { lossless: false, quality });
  } catch {
    throw conversionError();
  }
}

// 静止画として描き直し、撮影情報（EXIF）や元のファイル名は保存しない。
async function convertImage(file: File, purpose: 'attachment' | 'avatar'): Promise<AttachedImage> {
  if (!formats.includes(file.type)) throw formatError();
  if (file.size > 20 * 1024 * 1024)
    throw new UserError(uiText('1枚20MB以下のファイルを選んでください。', 'Choose an image up to 20 MB.'));

  const canvas = document.createElement('canvas');
  const bitmap = await createImageBitmap(file).catch(() => {
    throw formatError();
  });

  try {
    const { width, height } = bitmap;
    if (!width || !height || width * height > 50_000_000)
      throw new UserError(
        uiText('画像が大きすぎます。縮小してお試しください。', 'Image too large. Resize it and try again.'),
      );

    // アイコンは中央を正方形で切り抜く。添付画像は元の範囲をすべて残す。
    const avatar = purpose === 'avatar';
    const side = Math.min(width, height);
    const cropWidth = avatar ? side : width;
    const cropHeight = avatar ? side : height;
    const left = (width - cropWidth) / 2;
    const top = (height - cropHeight) / 2;

    const maxEdge = avatar ? MAX_AVATAR_EDGE : MAX_EDGE;
    const maxBytes = avatar ? MAX_AVATAR_BYTES : MAX_BYTES;
    let scale = Math.min(1, maxEdge / Math.max(cropWidth, cropHeight));
    let native = true;
    for (let attempt = 0; attempt < 8; ++attempt) {
      canvas.width = Math.max(1, Math.round(cropWidth * scale));
      canvas.height = Math.max(1, Math.round(cropHeight * scale));
      const ctx = canvas.getContext('2d', { colorSpace: 'srgb' });
      if (!ctx) throw conversionError();
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, left, top, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);

      const quality = attempt === 0 ? 87 : 78;
      const encoded = native ? await nativeWebP(canvas, quality) : undefined;
      if (!encoded) native = false;
      const bytes = encoded ?? encodePixels(ctx, quality);
      if (bytes.length <= maxBytes) {
        let raw = '';
        // 大きな画像で関数の引数の上限を超えないように、少しずつ文字列に直す。
        for (let i = 0; i < bytes.length; i += 8192)
          raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
        return { data: btoa(raw) };
      }

      // 容量が上限を超えたら、縦横の比率を保ったまま縮小して再試行する。
      scale *= Math.min(0.9, Math.sqrt(maxBytes / bytes.length));
    }

    throw new UserError(
      uiText(
        '変換後の画像が保存上限を超えています。画像の縦横を小さくしてお試しください。',
        'The converted image is still too large. Reduce its dimensions and try again.',
      ),
    );
  } finally {
    bitmap.close();
    // 連続して添付しても、前の画像の描画領域を抱え込まない。
    canvas.width = canvas.height = 0;
  }
}

function node<T extends keyof HTMLElementTagNameMap>(tag: T, cls: string, label = '') {
  const el = document.createElement(tag);
  el.className = cls;
  if (label) el.textContent = label;
  return el;
}

// 管理画面のダイアログと拡張の手動保存画面で、同じ添付欄を使う。
const styles = `
.tf-images{font:inherit;margin:15px 0 4px;color:#64584f;min-width:0}
.tf-images .tf-heading{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 10px;font-size:12px;font-weight:650;margin-bottom:7px}
.tf-images .tf-linked{font-size:12px;line-height:1.6;overflow-wrap:anywhere;margin:0 0 8px}
.tf-images .tf-count{font-variant-numeric:tabular-nums;color:#847569;font-weight:400}
.tf-images .tf-picker{display:none}
.tf-images .tf-drop[hidden],.tf-images .tf-note[hidden]{display:none}
.tf-images .tf-drop{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:4px 8px;width:100%;padding:12px 8px;min-height:52px;border-radius:10px;border:1px dashed #cebba9;color:#88604a;background:#fffbf5;cursor:pointer;font:inherit;font-size:12px}
.tf-images .tf-drop:hover,.tf-images .tf-drop.dragging{border-color:#c77954;background:#fff0e3}
.tf-images .tf-drop:disabled{cursor:default;opacity:.7}
.tf-images .tf-drop strong{font-weight:650;color:#974d35}
.tf-images .tf-row{display:flex;gap:12px;align-items:center;border:1px solid #eee3d9;border-radius:10px;padding:8px;margin-bottom:7px;background:#fffcf9}
.tf-images .tf-row.cover{border-color:#dca68d;background:#fff8f2}
.tf-images .tf-thumb{width:74px;height:64px;border-radius:6px;background:#f2ebe5;object-fit:contain}
.tf-images .tf-controls{display:flex;flex-wrap:wrap;align-items:center;gap:7px;flex:1;min-width:0}
.tf-images .tf-controls button{font:inherit;font-size:12px;padding:4px 7px;cursor:pointer;color:#754e3a;border-radius:6px;background:white;border:1px solid #e8daca}
.tf-images .tf-controls button[aria-pressed=true]{color:#fff;background:#974d35;border-color:#974d35}
.tf-images .tf-controls .tf-remove{background:none;color:#8c6455;border-color:transparent}
.tf-images .tf-share{display:flex;align-items:center;gap:7px;flex-basis:100%;margin:0;font:inherit;font-size:12px;cursor:pointer}
.tf-images .tf-share input{margin:0;width:15px;height:15px;accent-color:#b46643}
.tf-images .tf-note,.tf-images .tf-message{font-size:11px;color:#796858;line-height:1.6;margin:6px 0 0}
.tf-images .tf-message:empty{display:none}
.tf-images .tf-message.error{color:#a43621}
`;

export function attachmentEditor(
  host: HTMLElement,
  initial: Attachments | undefined,
  save: HTMLButtonElement,
  { allowSharing = true, canAdd = () => !save.disabled, linkedImages = 0 } = {},
) {
  const panel = node('section', 'tf-images');
  const heading = node('div', 'tf-heading');
  const title = node('span', 'tf-total', uiText('添付画像', 'Attachments'));
  const count = node('span', 'tf-count');
  heading.append(title, count);

  const picker = node('input', 'tf-picker');
  picker.type = 'file';
  picker.multiple = true;
  picker.accept = formats.join(',');

  const drop = node('button', 'tf-drop');
  drop.type = 'button';
  drop.append(
    node('strong', '', uiText('＋ 画像を選ぶ', '＋ Choose images')),
    node('span', '', uiText('ドロップ・貼り付けも可', 'Or drop or paste here')),
  );

  const list = node('div', 'tf-list');
  const message = node('div', 'tf-message');
  message.setAttribute('role', 'status');
  const note = node(
    'p',
    'tf-note',
    uiText(
      '1枚20MBまで。静止画に圧縮して保存します。クラウド接続中は画像も同期します。',
      'Up to 20 MB each. Saved as compressed still images. Images sync when connected.',
    ),
  );

  const sharing = node(
    'p',
    'tf-note',
    uiText(
      'MCPで画像共有を有効にすると、チェックした画像がAIに送られることがあります。',
      'If image sharing is enabled in MCP, checked images may be sent to AI tools.',
    ),
  );

  panel.append(node('style', '', styles), heading, list, drop, picker, message, note);
  if (linkedImages) {
    const info = node('div', 'tf-linked', xImageLabel(linkedImages));
    info.append(node('p', 'tf-note', linkedImageHint()));
    heading.after(info);
  }
  if (allowSharing) panel.append(sharing);

  // キャンセルで元に戻せるよう、共有のチェックも含めて画像ごとにコピーして編集する。
  const images = initial?.images.map((img) => ({ ...img })) ?? [];
  const listeners = new Set<() => void>();
  let cover = initial?.cover;
  let busy = false,
    changed = false;

  function render() {
    list.replaceChildren();
    const bytes = images.reduce((n, img) => n + img.data.length, 0);
    if (linkedImages) title.textContent = attachmentTotal(linkedImages, images.length);
    count.textContent =
      (bytes ? uiText('保存時 約', 'Estimated size: ') + Math.ceil(bytes / 1024) + ' KiB　' : '') +
      (linkedImages ? manualImageLabel(images.length, MAX_IMAGES) : images.length + ' / ' + MAX_IMAGES);

    drop.disabled = busy || images.length >= MAX_IMAGES;
    drop.hidden = images.length >= MAX_IMAGES;
    sharing.hidden = !images.length;

    for (const [i, image] of images.entries()) {
      const selected = cover === i;
      const row = node('div', 'tf-row' + (selected ? ' cover' : ''));
      const thumb = node('img', 'tf-thumb');
      thumb.src = imageSrc(image);
      thumb.alt = uiText('添付画像 ', 'Attachment ') + (i + 1);

      const controls = node('div', 'tf-controls');
      const choose = node(
        'button',
        'tf-cover',
        selected ? uiText('✓ サムネイル', '✓ Cover') : uiText('サムネイルにする', 'Set as cover'),
      );
      choose.type = 'button';
      choose.title = selected
        ? uiText('サムネイルの指定を解除', 'Remove cover')
        : uiText('この画像をカードに表示', 'Show on card');
      choose.setAttribute('aria-pressed', String(selected));
      choose.onclick = () => {
        cover = selected ? undefined : i;
        changed = true;
        render();
        list.querySelectorAll<HTMLButtonElement>('.tf-cover')[i]?.focus();
      };

      const remove = node('button', 'tf-remove', uiText('削除', 'Move to trash'));
      remove.type = 'button';
      remove.setAttribute(
        'aria-label',
        uiText('添付画像', 'Attachments') + (i + 1) + uiText('を削除', ' · Remove'),
      );
      remove.onclick = () => {
        // 画像を削除したら、サムネイルの番号を新しい並びに合わせる。
        images.splice(i, 1);
        if (cover === i) cover = images.length ? 0 : undefined;
        else if (cover !== undefined && cover > i) cover--;

        changed = true;
        message.textContent = '';
        render();
        (
          list.querySelectorAll<HTMLButtonElement>('.tf-remove')[Math.min(i, images.length - 1)] ?? drop
        ).focus();
      };

      controls.append(choose, remove);
      // 共有設定のない画面では既存の許可を維持し、新しい画像には許可を付けない。
      if (allowSharing) {
        const share = node('label', 'tf-share');
        const consent = node('input', '');
        consent.type = 'checkbox';
        consent.checked = !!image.share;
        consent.onchange = () => {
          if (consent.checked) image.share = true;
          else delete image.share;
          changed = true;
          for (const listener of listeners) listener();
        };
        share.append(consent, uiText('この画像をMCPで共有', 'Share this image via MCP'));
        controls.append(share);
      }
      row.append(thumb, controls);
      list.append(row);
    }
    for (const listener of listeners) listener();
  }

  async function add(files: File[]) {
    if (busy || !canAdd() || !files.length) return;
    message.classList.remove('error');

    if (images.length + files.length > MAX_IMAGES) {
      message.classList.add('error');
      message.textContent =
        uiText('添付できる画像は1枚のカードに', 'Maximum images per card: ') +
        MAX_IMAGES +
        uiText('枚までです。', '.');
      return;
    }

    busy = save.disabled = drop.disabled = list.inert = true;
    message.textContent = uiText('画像を圧縮しています…', 'Compressing images…');
    try {
      // 途中で変換に失敗した場合に一部だけ追加されないよう、全画像がそろうまで一覧を変えない。
      const prepared: AttachedImage[] = [];
      for (const file of files) prepared.push(await prepareImage(file));

      if (!images.length) cover = 0;
      images.push(...prepared);
      changed = true;
      message.textContent = '';
    } catch (error) {
      message.classList.add('error');
      message.textContent = userErrorMessage(
        error,
        uiText('画像を読み込めませんでした。', 'Couldn’t read the image.'),
      );
    } finally {
      busy = save.disabled = list.inert = false;
      render();
    }
  }

  drop.onclick = () => picker.click();
  picker.onchange = () => {
    const files = Array.from(picker.files ?? []);
    picker.value = '';
    void add(files);
  };

  // メモや本文への通常のテキスト貼り付けは妨げない。
  host.addEventListener('paste', (event) => {
    const files = Array.from(event.clipboardData?.files ?? []);
    if (!files.some((f) => f.type.startsWith('image/'))) return;
    event.preventDefault();
    void add(files);
  });

  host.addEventListener('dragover', (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    drop.classList.add('dragging');
  });
  host.addEventListener('dragleave', () => drop.classList.remove('dragging'));
  host.addEventListener('drop', (event) => {
    drop.classList.remove('dragging');
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    void add(Array.from(event.dataTransfer.files));
  });

  render();

  return {
    panel,
    get busy() {
      return busy;
    },
    hasImages: () => images.length > 0,
    onImagesChange(listener: () => void) {
      listeners.add(listener);
    },
    // 下書きで付けた共有許可を、復元だけで有効にしない。保存済みで今も許可した画像だけ残す。
    restoreDraft(draft: Attachments) {
      if (busy) return false;
      const restored = draft.images.map(({ share, ...image }) =>
        share && initial?.images.some((saved) => saved.share && saved.data === image.data)
          ? { ...image, share }
          : image,
      );
      images.splice(0, images.length, ...restored);
      cover = draft.cover;
      changed = true;
      render();
      return true;
    },
    add,
    focusCover() {
      (list.querySelector<HTMLButtonElement>('.tf-cover') ?? drop).focus();
      panel.scrollIntoView({ block: 'center' });
    },
    // 変更なしなら項目を省き、全画像を削除したときは空の配列を渡す。
    changes: () =>
      changed
        ? {
            attachments: {
              images: images.map((image) => ({ ...image })),
              ...(cover !== undefined && { cover }),
            },
          }
        : {},
  };
}
