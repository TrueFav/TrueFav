import { UserError } from './user-error';
import { uiText } from './i18n';
import { publicationDate } from './publication';
export { publicationDate } from './publication';
import type { Bookmark, BookmarkDraft, Favorite, CapturedPost, MediaItem, TextLink } from './types';
import { mediaPost, readSavedSocial, youtubeVideoId } from './social';
import { youtubeChannelUrl } from './youtube';
import { normalizePixivWork } from './pixiv';
import { normalizeInstagram } from './instagram';
import { originalShortUrl } from './short-link';
import { normalizeAttachments, validateAvatarImage } from './attachments';
import { fileLink } from './file-links';
import { isSocialThumbnailPage, normalizePageImage } from './page-image';
import { isNoteUrl, noteHost } from './note-url';
import { readNoteLinks } from './note-bindings';
import { readDaily } from './daily-fields';

const record = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v))
    throw new UserError(uiText('投稿の形式が正しくありません。', 'Invalid post format.'));
  return v as Record<string, unknown>;
};

const str = (v: unknown, max: number, fallback = '') => {
  if (v == null) return fallback;
  if (typeof v !== 'string' || v.length > max)
    throw new UserError(
      uiText('投稿の文字数または形式が正しくありません。', 'Invalid post length or format.'),
    );
  return v;
};

export function safeUrl(v: unknown, httpsOnly = false): string {
  if (typeof v !== 'string' || v.length > 8192) return '';
  try {
    const u = new URL(v);
    if (u.hostname.replace(/\.$/, '') === noteHost) return '';
    return (u.protocol === 'https:' || (!httpsOnly && u.protocol === 'http:')) && !u.username && !u.password
      ? u.href
      : '';
  } catch {
    return '';
  }
}

// 本文内のリンクは保存された順に確認する。本文からはみ出す範囲や、前のリンクと重なる範囲は捨てる。
export function normalizeTextLinks(value: unknown, text: string): TextLink[] {
  if (!Array.isArray(value)) return [];

  const links: TextLink[] = [];
  let cursor = 0;
  for (const item of value.slice(0, 100)) {
    if (!item || typeof item !== 'object') continue;
    const { start, end } = item;
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < cursor ||
      end <= start ||
      end > text.length
    )
      continue;

    const url = safeUrl(item.url);
    if (!url || !text.slice(start, end).trim()) continue;
    links.push({ start, end, url });
    cursor = end;
  }

  return links;
}

export function normalizeTags(v: unknown): string[] {
  if (!Array.isArray(v) || v.length > 100)
    throw new UserError(uiText('タグは1件につき32個までです。', 'Up to 32 tags per item.'));

  // 前後の空白を取り、濁点などの表記をそろえる。重複を除いた数で上限を判定する。
  const tags = [...new Set(v.map((t) => str(t, 80).normalize('NFC').trim()).filter(Boolean))];
  if (tags.length > 32)
    throw new UserError(uiText('タグは1件につき32個までです。', 'Up to 32 tags per item.'));
  return tags;
}

function date(v: unknown): string {
  const text = str(v, 64);
  if (!text || !Number.isFinite(Date.parse(text)))
    throw new UserError(uiText('日時が正しくありません。', 'Invalid date or time.'));
  return new Date(text).toISOString();
}

export function normalizeCapture(input: unknown): CapturedPost {
  const v = record(input),
    author = record(v.author);
  const id = str(v.id, 30);
  if (!/^\d{1,30}$/.test(id))
    throw new UserError(uiText('投稿の形式が正しくありません。', 'Invalid post format.'));
  const handle = str(author.handle, 80).replace(/^@/, '');
  if (!/^[a-zA-Z0-9_]{1,80}$/.test(handle))
    throw new UserError(uiText('投稿者が正しくありません。', 'Invalid author.'));

  const media: MediaItem[] = [];
  if (Array.isArray(v.media))
    for (const item of v.media.slice(0, 16)) {
      const m = record(item),
        url = safeUrl(m.url, true),
        previewUrl = safeUrl(m.previewUrl, true);
      if ((m.type === 'image' || m.type === 'video') && (url || previewUrl))
        media.push({ type: m.type, url: url || previewUrl, ...(previewUrl ? { previewUrl } : {}) });
    }

  const text = str(v.text, 100000);
  const textLinks = normalizeTextLinks(v.textLinks, text);
  if (v.source !== 'like' && v.source !== 'bookmark' && v.source !== 'manual' && v.source !== 'import')
    throw new UserError(uiText('保存元が正しくありません。', 'Invalid source.'));

  return {
    kind: 'post',
    id,
    text,
    ...(textLinks.length ? { textLinks } : {}),
    author: {
      name: str(author.name, 300, handle),
      handle,
      ...(safeUrl(author.avatarUrl, true) ? { avatarUrl: safeUrl(author.avatarUrl, true) } : {}),
    },
    url: `https://x.com/${handle}/status/${id}`,
    postedAt: v.postedAt ? date(v.postedAt) : null,
    media,
    links: Array.isArray(v.links)
      ? [
          ...new Set(
            v.links
              .slice(0, 100)
              .map((x) => safeUrl(x))
              .filter(Boolean),
          ),
        ]
      : [],
    tags: normalizeTags(v.tags ?? []),
    source: v.source,
  };
}

// Markdownの字下げ、行末の空白、改行は本文の一部。空白だけのメモは空欄として扱う。
export function normalizeMemo(value: unknown): string | undefined {
  const raw = str(value, 100000);
  return raw.trim() ? raw : undefined;
}

// 無題は全言語で空文字のまま保存する。表示用の名前や本文をタイトル・概要に複製しない。
export function normalizeNoteFields(input: { title?: unknown; memo?: unknown }) {
  const memo = normalizeMemo(input.memo);
  if (!memo) throw new UserError(uiText('メモの本文を入力してください。', 'Enter the note text.'));
  return { title: str(input.title, 2048).trim(), text: '', memo };
}

export function normalizeAuthorName(value: unknown): string {
  if (typeof value !== 'string' || /[\u0000-\u001f]/.test(value))
    throw new UserError(uiText('投稿者名の形式が正しくありません。', 'Invalid author name.'));
  return str(value, 300).trim();
}

export function normalizeYoutubeChannel(url: string, value: unknown) {
  if (value === undefined) return;
  if (youtubeVideoId(url)) {
    // 未設定と解除済みの違いを復元・同期後も残す。
    if (value === '') return '';
    const channel = youtubeChannelUrl(value);
    if (channel) return channel;
  }
  throw new UserError(
    uiText(
      'YouTubeのチャンネルURLまたは@ハンドルを確認してください。',
      'Check the YouTube channel URL or @handle.',
    ),
  );
}

// 過去のカードの HTTPS URL か、自分で選んだ画像から作った WebP のどちらかを保存する。
export function normalizeAvatarOverride(value: unknown): string | undefined {
  if (value === undefined || value === '') return;
  const url = safeUrl(value, true);
  // 日本語のパスは URL への変換後に長くなる。再読み込み時の上限も満たすことを確認する。
  if (url && url.length <= 8192) return url;
  return validateAvatarImage(value);
}

function manualFields(v: Record<string, unknown>) {
  const attachments = normalizeAttachments(v.attachments);
  const avatarOverride = v.deletedAt ? undefined : normalizeAvatarOverride(v.avatarOverride);
  return {
    ...(attachments && !v.deletedAt && { attachments }),
    ...(avatarOverride && { avatarOverride }),
    ...(v.authorOverride !== undefined ? { authorOverride: normalizeAuthorName(v.authorOverride) } : {}),
    ...(v.textEdited === true ? { textEdited: true as const } : {}),
  };
}

export function normalizeNicoAuthor(url: string, input: unknown): BookmarkDraft['nicoAuthor'] {
  if (!input || typeof input !== 'object') return;
  const site = mediaPost(url)?.network;
  if (site !== 'niconico' && site !== 'seiga') return;

  const { name, id } = input as Record<string, unknown>;
  if (typeof name !== 'string' || !name.trim() || name.length > 300 || /[\u0000-\u001f\u007f]/.test(name))
    return;
  const valid =
    typeof id === 'string' &&
    /^(?:ch)?[1-9]\d{0,19}$/.test(id) &&
    (site === 'niconico' || !id.startsWith('ch'));
  return { name: name.trim(), ...(valid && { id }) };
}

function normalizeNicoTags(url: string, input: unknown) {
  if (!Array.isArray(input)) return;
  const site = mediaPost(url)?.network;
  if (site !== 'niconico' && site !== 'seiga') return;

  const tags = new Set<string>();
  for (const value of input.slice(0, 64)) {
    if (typeof value !== 'string' || value.length > 100) continue;
    const tag = value.trim();
    if (tag && !/[\u0000-\u001f\u007f]/.test(tag)) tags.add(tag);
    if (tags.size === 32) break;
  }
  if (tags.size) return [...tags];
}

// バックアップからも端末のパスやファイルの読み取り権限は取り込まない。
function localFileInfo(url: string, value: unknown) {
  if (value === undefined) return;
  const { name, size, modified, sha256 } = record(value);
  if (
    fileLink(url)?.provider !== 'local' ||
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 1024 ||
    /[\\/\p{Cc}\p{Bidi_Control}]/u.test(name) ||
    name === '.' ||
    name === '..' ||
    typeof size !== 'number' ||
    !Number.isSafeInteger(size) ||
    size < 0 ||
    typeof modified !== 'number' ||
    !Number.isSafeInteger(modified) ||
    Math.abs(modified) > 8.64e15 ||
    (sha256 !== undefined && (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)))
  )
    throw new UserError(uiText('ファイル情報が正しくありません。', 'Invalid file details.'));

  return { name, size, modified, ...(sha256 && { sha256 }) };
}

// 共有キーを含むことがあるため、入力したURLは書き換えずに判定する。
export function normalizeFileCloudUrl(file: BookmarkDraft['file'], value: unknown) {
  if (value === undefined || value === '') return;
  const url = typeof value === 'string' ? value.trim() : '';
  const link = file && fileLink(url);
  if (!link || link.provider === 'local' || new URL(url).hostname === 'files.truefav.invalid')
    throw new UserError(
      uiText(
        'クラウド上の個別ファイルへのHTTPSリンクを指定してください。',
        'Choose an HTTPS link to an individual cloud file.',
      ),
    );
  return url;
}

// 追加のSNS連携から一般サイトのURLが届くこともある。SNSのカードに残すのは
// normalizePageImage で作品ごとに照合されたサムネイルと、その解除指定だけ。
export function canKeepPageImage(page: Pick<Bookmark, 'url' | 'file' | 'social'>) {
  return !page.file && (!page.social || isSocialThumbnailPage(page.url));
}

export function normalizeBookmark(input: unknown): BookmarkDraft {
  const v = record(input),
    url = safeUrl(v.url);
  if (!url || url.length > 8192)
    throw new UserError(
      uiText('http または https から始まる有効なURLを入力してください。', 'Enter a valid HTTP or HTTPS URL.'),
    );

  const postedAt = publicationDate(v.postedAt);
  const file = localFileInfo(url, v.file);
  const pageImage = v.deletedAt || file ? undefined : normalizePageImage(url, v.pageImage);
  const fileCloudUrl = normalizeFileCloudUrl(file, v.fileCloudUrl);
  const pixiv = normalizePixivWork(url, v.pixiv, v.deletedAt || file ? undefined : v.pageImage);
  const instagram = normalizeInstagram(url, v.instagram);
  const short = !v.deletedAt && !file && originalShortUrl(url, v.originalShortUrl);
  const nicoTags = normalizeNicoTags(url, v.nicoTags);
  const nicoAuthor = normalizeNicoAuthor(url, v.nicoAuthor);
  const youtubeChannel = v.deletedAt ? undefined : normalizeYoutubeChannel(url, v.youtubeChannel);
  const memo = normalizeMemo(v.memo);

  return {
    url,
    title: str(v.title, 2048).trim() || file?.name || pixiv?.title || new URL(url).hostname,
    ...(pageImage !== undefined && { pageImage }),
    ...(file && { file }),
    ...(fileCloudUrl && { fileCloudUrl }),
    text: str(v.text, 100000).trim(),
    ...manualFields(v),
    ...(memo ? { memo } : {}),
    ...(postedAt ? { postedAt } : {}),
    ...(pixiv ? { pixiv } : {}),
    ...(nicoAuthor && { nicoAuthor }),
    ...(nicoTags ? { nicoTags } : {}),
    ...(instagram ? { instagram } : {}),
    ...(short && { originalShortUrl: short }),
    ...(youtubeChannel !== undefined && { youtubeChannel }),
  };
}

// 完全に削除したことをほかの端末にも伝えるため、カードの種類、ID、削除日時で記録を作る。
// 形式上必要な欄は空の値などで埋め、元の URL や投稿者、保存した内容を残さない。
export function deletionMarker(kind: Favorite['kind'], id: string, stamp: string): Favorite {
  const common = {
    id,
    savedAt: stamp,
    updatedAt: stamp,
    deletedAt: stamp,
    purged: true as const,
    tags: [],
    text: '',
    url: 'https://deleted.invalid/',
  };

  if (kind === 'bookmark' && /^web-[a-f0-9]{64}$/.test(id)) return { ...common, kind, title: '' };
  if (kind === 'post' && /^\d{1,30}$/.test(id))
    return {
      ...common,
      kind,
      postedAt: null,
      author: { handle: '', name: '' },
      media: [],
      links: [],
      source: 'manual',
    };
  throw new UserError(uiText('削除記録を確認できませんでした。', 'Couldn’t verify the deletion record.'));
}

function noteMetadata(v: Record<string, unknown>) {
  const fields: Pick<Bookmark, 'notePath' | 'noteAliases' | 'attachments'> = {};
  if (v.deletedAt) return fields;
  if (v.notePath !== undefined) {
    const path = str(v.notePath, 2048);
    if (
      !/\.(md|markdown)$/i.test(path) ||
      /[\\:\p{Cc}\p{Bidi_Control}]/u.test(path) ||
      path.split('/').some((x) => !x || x === '.' || x === '..')
    )
      throw new UserError(uiText('メモの形式が正しくありません。', 'Invalid note format.'));
    fields.notePath = path;
  }
  if (v.noteAliases !== undefined) {
    if (!Array.isArray(v.noteAliases) || v.noteAliases.length > 32)
      throw new UserError(uiText('メモの形式が正しくありません。', 'Invalid note format.'));
    const aliases = v.noteAliases
      .map((a) => str(a, 256).trim())
      .filter((a) => a && !/[\p{Cc}\p{Bidi_Control}]/u.test(a));
    if (aliases.length) fields.noteAliases = [...new Set(aliases)];
  }
  const images = normalizeAttachments(v.attachments);
  if (images) fields.attachments = images;
  return fields;
}

export function normalizePost(input: unknown): Favorite {
  const v = record(input);

  // 削除済みの記録には本文や元の URL がないため、通常のカードとは分けて先に処理する。
  if (v.purged === true && v.deletedAt && v.updatedAt === v.deletedAt) {
    return deletionMarker(v.kind as Favorite['kind'], str(v.id, 68), date(v.deletedAt));
  }
  const noteLinks =
    typeof v.memo === 'string' && v.memo.length <= 100000 && !v.deletedAt
      ? readNoteLinks(v.noteLinks, v.memo)
      : undefined;
  const note = v.kind === 'bookmark' && typeof v.url === 'string' && isNoteUrl(v.url);
  const daily = !v.deletedAt && readDaily(v.daily, note);
  const common = {
    ...(noteLinks && { noteLinks }),
    ...(daily && { daily }),
    ...(!v.deletedAt && v.trashedAt ? { trashedAt: date(v.trashedAt) } : {}),
    savedAt: date(v.savedAt),
    updatedAt: date(v.updatedAt),
    ...(v.deletedAt ? { deletedAt: date(v.deletedAt) } : {}),
  };

  if (v.kind === 'bookmark') {
    const id = str(v.id, 68);
    if (!/^web-[a-f0-9]{64}$/.test(id))
      throw new UserError(
        uiText('ブックマークの内容を確認できませんでした。', 'Couldn’t verify the bookmark.'),
      );
    // 内部キーを受け取れるのは保存したカードを復元するときだけ。
    if (typeof v.url === 'string' && isNoteUrl(v.url)) {
      return {
        kind: 'bookmark',
        id,
        url: v.url,
        ...normalizeNoteFields(v),
        ...noteMetadata(v),
        tags: normalizeTags(v.tags ?? []),
        ...common,
      };
    }
    const page = normalizeBookmark(input);
    const social = readSavedSocial(page.url, v.social);
    if (page.pageImage !== undefined && !canKeepPageImage({ url: page.url, social })) delete page.pageImage;

    return {
      kind: 'bookmark',
      id,
      ...page,
      ...(social ? { social } : {}),
      ...(!page.postedAt && v.postedAtCleared === true ? { postedAtCleared: true } : {}),
      tags: normalizeTags(v.tags ?? []),
      ...common,
    };
  }

  if (v.kind != null && v.kind !== 'post')
    throw new UserError(uiText('未対応のデータ形式です。', 'Unsupported data format.'));
  const c = normalizeCapture(input);
  const memo = normalizeMemo(v.memo);
  return { ...c, ...manualFields(v), ...(memo ? { memo } : {}), tags: c.tags ?? [], ...common };
}
