import { MAX_BYTES, MAX_IMAGES } from './attachments';
import { canvasWebP } from './canvas-webp';
import { base64, binary } from './profile-crypto';
import { bookmarkId, createBookmark } from './bookmark';
import { insertIncomingLink } from './incoming-link';
import { postAuthor } from './post-details';
import { noteUrl } from './note-url';
import { inProfile, openedProfile } from './profile-context';
import { importPost, updateAnnotations } from './repository';
import { appendQuote, sharedQuote } from './quote';
import { enrichSharedLink } from './share-enrichment';
import type { ShortLinkResolver } from './short-link';
import { prepareSharedImageNote } from './shared-image-note';
import type { Bookmark, Favorite } from './types';
import { normalizeMemo, normalizeNoteFields, normalizeTags } from './validation';
import { isBareLink, linkInText } from './web-share';

// OS側で受付時にIDと時刻を確定する。同じ共有の再試行では両方とも変えない。
export type MobileReceipt = {
  // 保存先は受信データから信頼しない。選択が必要な受付は本体での確認が必須。
  destination?: 'choose';
  receiptId: string;
  receivedAt: string;
  text?: string;
  quote?: true;
  title?: string;
  memo?: string;
  tags?: string[];
  images?: string[];
};

type ImportResult = { status: 'added' | 'duplicate' | 'conflict'; id: string };

function requireTarget(id?: string) {
  if (id) {
    if (!inProfile() || openedProfile()?.id !== id) invalid();
    return;
  }
  if (
    inProfile() ||
    (typeof history !== 'undefined' && history.state?.truefavOpenProfile) ||
    (typeof document !== 'undefined' && document.documentElement.dataset.demo === 'true') ||
    (typeof location !== 'undefined' && new URLSearchParams(location.search).get('demo') === '1')
  )
    throw new Error('Mobile shares require the main library');
}

function invalid(): never {
  throw new Error('Invalid mobile share');
}

function field(value: unknown, limit: number) {
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.length > limit || value.includes('\0')) invalid();
  return value;
}

function encodedImage(value: string) {
  // AndroidもsRGBへの描き直し後にICCPを付けることがある。端末の圧縮済み画像だけに
  // Web版のキャンバスと同じ処理を使う。同期・復元時の画像検査は変更しない。
  if (value.length > Math.ceil(MAX_BYTES / 3) * 4) invalid();
  const bytes = binary(value);
  if (
    bytes.length > MAX_BYTES ||
    bytes.length < 12 ||
    new DataView(bytes.buffer).getUint32(4, true) + 8 !== bytes.length
  )
    invalid();
  const cleaned = canvasWebP(bytes);
  return cleaned.length === bytes.length ? value : base64(cleaned);
}

// 許可された項目だけを取り出す。端末のURIやファイル名、OCR、AI共有フラグは引き継がない。
function readReceipt(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid();
  const data = input as Record<string, unknown>;
  const { receiptId, receivedAt } = data;
  if (typeof receiptId !== 'string' || !noteUrl(receiptId)) invalid();
  if (
    typeof receivedAt !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(receivedAt)
  )
    invalid();
  const stamp = receivedAt.includes('.') ? receivedAt : receivedAt.slice(0, -1) + '.000Z';
  if (!Number.isFinite(Date.parse(stamp)) || new Date(stamp).toISOString() !== stamp) invalid();

  const images = data.images === undefined ? [] : data.images;
  const tags = data.tags === undefined ? [] : data.tags;
  if (
    !Array.isArray(images) ||
    images.length > MAX_IMAGES ||
    !Array.from(images).every((v) => typeof v === 'string')
  )
    invalid();
  if (!Array.isArray(tags) || tags.length > 100 || !Array.from(tags).every((v) => typeof v === 'string'))
    invalid();
  const text = field(data.text, 100000);
  const title = field(data.title, 2048).trim();
  const memo = normalizeMemo(field(data.memo, 100000));
  if (data.quote !== undefined && (data.quote !== true || !text.trim() || images.length)) invalid();
  if (!text.trim() && !images.length && !memo) invalid();
  if ([text, title].some((v) => /^(?:content|file|blob|javascript|data|intent):/i.test(v.trimStart())))
    invalid();
  return {
    receiptId,
    receivedAt: stamp,
    images: Array.from(images as string[], encodedImage),
    tags: normalizeTags(tags),
    quote: data.quote === true ? sharedQuote(text, title) : undefined,
    text,
    title,
    memo,
  };
}

// URLが同じでも、追加情報を捨てるかどうかは本人に委ねる。別端末で削除されたURLも復活させない。
function existingStatus(
  old: Favorite,
  page: Bookmark,
  hasTitle: boolean,
  edited: boolean,
): ImportResult['status'] {
  if (old.deletedAt || old.trashedAt) return 'conflict';
  if (hasTitle && (old.kind !== 'bookmark' || page.title !== old.title)) return 'conflict';
  if (page.text && page.text !== old.text) return 'conflict';
  if (page.authorOverride !== undefined && page.authorOverride !== postAuthor(old)) return 'conflict';
  if (page.memo && page.memo !== old.memo) return 'conflict';
  if (page.tags.some((tag) => !old.tags.includes(tag))) return 'conflict';
  if (page.attachments?.images.some((image, i) => old.attachments?.images[i]?.data !== image.data))
    return 'conflict';
  // 同じ画像でも、手動で選んだ表紙が違えば保存済みとして編集を閉じない。
  if (edited && page.attachments && page.attachments.cover !== old.attachments?.cover) return 'conflict';
  if (edited && page.pageImage && (old.kind !== 'bookmark' || page.pageImage !== old.pageImage))
    return 'conflict';
  return 'duplicate';
}

// added / duplicate のときだけOSの受信データを片付ける。例外と conflict は再確認用に残す。
export async function importReceipt(
  input: unknown,
  editor?: {
    created?: (post: Bookmark) => void;
    cover?: number;
    pageImage?: string;
    source?: Partial<Pick<Bookmark, 'text' | 'authorOverride' | 'textEdited'>>;
  },
  profileId?: string,
  onCreated?: (card: Bookmark) => void,
  allowLookup: () => boolean = () => true,
  shortLinks?: ShortLinkResolver,
): Promise<ImportResult> {
  const destination = (input as MobileReceipt | null)?.destination;
  if (destination !== undefined || profileId !== undefined) {
    if (destination !== 'choose' || !profileId || editor) invalid();
  }
  requireTarget(profileId);
  const { receiptId, receivedAt, images, tags, title, text, memo: comment, quote } = readReceipt(input);
  if (quote && editor) invalid();
  const memo = quote ? appendQuote(undefined, quote, comment) : comment;
  const link = quote ? (quote.url ? { url: quote.url, text: '' } : undefined) : linkInText(text.trim());
  if (link) {
    if (new URL(link.url).hostname.replace(/\.$/, '') === 'files.truefav.invalid') invalid();
    const name = !editor && title === link.url ? '' : title;
    const original = await createBookmark({
      url: link.url,
      // OSの受信内容は従来どおりURLと本文を分離。編集画面の説明に含まれるURLは再解釈しない。
      text: editor?.source?.text ?? (link.text === name ? '' : link.text),
      textEdited: editor?.source?.textEdited,
      authorOverride: editor?.source?.authorOverride,
      title: name,
      pageImage: images.length ? undefined : editor?.pageImage,
      memo,
      tags,
      // ホーム画面等から届いた項目を表紙指定として扱わない。手入力時だけ選択・解除を受け取る。
      attachments: images.length
        ? { cover: editor ? editor.cover : 0, images: images.map((data) => ({ data })) }
        : undefined,
    });
    original.savedAt = original.updatedAt = receivedAt;
    const check = () => requireTarget(profileId);
    const page =
      editor || profileId || quote
        ? original
        : await enrichSharedLink(original, check, allowLookup, shortLinks);
    const old = await insertIncomingLink(page, check, 'personal');
    // 引用を選んだ場合だけ既存のメモへ追記する。再送・削除済み・別の版だった場合は上書きしない。
    if (old && quote) {
      if (old.deletedAt || old.trashedAt) return { status: 'conflict', id: old.id };
      const next = appendQuote(old.memo, quote, comment);
      const combined = normalizeTags([...old.tags, ...tags]);
      if (next === old.memo && combined.length === old.tags.length)
        return { status: 'duplicate', id: old.id };
      await updateAnnotations(
        old.id,
        { memo: next, tags: combined },
        (current) => {
          check();
          return current.url === old.url && current.updatedAt === old.updatedAt;
        },
        old.memo ?? '',
      );
      return { status: 'added', id: old.id };
    }
    // 追加されたタグや公開情報だけの違いは、本人が入力した変更と区別する。
    if (old) return { status: existingStatus(old, original, !!name, !!editor), id: old.id };
    editor?.created?.(page);
    onCreated?.(page);
    return { status: 'added', id: page.id };
  }
  if (!quote && isBareLink(text.trim())) invalid();

  // 複数のURLが届いたら先頭だけを選ばず、文章全体を1件のメモに残す。
  const body = quote ? memo : [normalizeMemo(text), memo].filter(Boolean).join('\n\n');
  const url = noteUrl(receiptId);
  const note: Bookmark = images.length
    ? await prepareSharedImageNote({ receiptId, receivedAt, images, title, memo: body, tags })
    : {
        kind: 'bookmark',
        id: await bookmarkId(url),
        url,
        ...normalizeNoteFields({ title, memo: body }),
        tags,
        savedAt: receivedAt,
        updatedAt: receivedAt,
      };
  requireTarget(profileId);
  const added = await importPost(note, 'personal');
  if (added) onCreated?.(note);
  return { status: added ? 'added' : 'duplicate', id: note.id };
}
