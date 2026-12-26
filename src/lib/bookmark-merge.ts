// 保存済みカードに今回の入力を重ねる規則。取得処理を外した版でも、既存の項目は保持する。
// page は今回作った候補、old は比較元。変更するのは候補だけで、ここでは保存しない。
import type { Attachments } from './attachments';
import { isSocialThumbnailPage, normalizePageImage } from './page-image';
import { canRefreshPixivPreview, normalizePixivWork, preferredPixivPreview } from './pixiv';
import { isSocialBookmark } from './post-details';
import { pixivArtworkId } from './social';
import type { Bookmark, BookmarkDraft, Favorite } from './types';
import { canKeepPageImage, normalizeFileCloudUrl } from './validation';

export type BookmarkMode = 'capture' | 'new' | 'edit' | 'append-description' | 'youtube-channel' | 'later';

// 作品情報を再取得できなかった場合は、前回の作者や作品タグを残す。
function mergeWorkDetails(page: Bookmark, old: Bookmark, input: BookmarkDraft, editing: boolean) {
  if (old.pixiv || page.pixiv?.previewUrl || page.pixiv?.coverSource) {
    const merged = { ...old.pixiv, ...page.pixiv };
    const refreshPreview = !editing && canRefreshPixivPreview(old, !!old.attachments);
    merged.previewUrl = refreshPreview
      ? preferredPixivPreview(old.pixiv?.previewUrl, page.pixiv?.previewUrl)
      : old.pixiv?.previewUrl;
    merged.coverSource = refreshPreview
      ? preferredPixivPreview(old.pixiv?.coverSource, page.pixiv?.coverSource)
      : old.pixiv?.coverSource;
    // 作者名が変わったときに、前の作者のIDを使い回さない。
    if (!page.pixiv?.authorId && old.pixiv?.author !== merged.author) delete merged.authorId;
    page.pixiv = normalizePixivWork(page.url, merged);
  }

  if (old.nicoAuthor) {
    const missingAuthorId = !page.nicoAuthor?.id && old.nicoAuthor.name === page.nicoAuthor?.name;
    if (editing || !page.nicoAuthor || missingAuthorId) page.nicoAuthor = old.nicoAuthor;
  }
  if (old.nicoTags && (!page.nicoTags || editing)) page.nicoTags = old.nicoTags;
  if (old.originalShortUrl && page.url === old.url) page.originalShortUrl = old.originalShortUrl;

  if (old.instagram) {
    if (!editing || input.instagram === undefined) page.instagram = old.instagram;
    else if (!page.instagram?.author) page.instagram = { authorCleared: true };
  }
}

function mergePublicationDate(page: Bookmark, old: Bookmark, input: BookmarkDraft, editing: boolean) {
  if (old.postedAt && (!editing || input.postedAt === undefined)) page.postedAt = old.postedAt;

  // 編集画面の空欄は利用者による削除。次の自動取得で日付を復活させない。
  const clearedNow = editing && old.postedAt && input.postedAt === '';
  const stillCleared = old.postedAtCleared && (!editing || !page.postedAt);
  if (clearedNow || stillCleared) {
    delete page.postedAt;
    page.postedAtCleared = true;
  }
}

// 表紙の指定を外したときと、最後の添付を消したときは自動補完を止める。
export function rememberCoverChoice(item: Favorite, previous?: Attachments) {
  if (item.kind !== 'bookmark') return;
  const cleared = previous && (!item.attachments || previous.cover !== undefined);
  if (!pixivArtworkId(item.url)) {
    if (
      cleared &&
      item.attachments?.cover === undefined &&
      canKeepPageImage(item) &&
      normalizePageImage(item.url, '') === ''
    )
      item.pageImage = '';
    return;
  }
  if (item.attachments?.cover !== undefined) {
    if (item.pixiv?.coverCleared)
      item.pixiv = normalizePixivWork(item.url, { ...item.pixiv, coverCleared: undefined });
  } else if (cleared) {
    item.pixiv = { ...item.pixiv, coverCleared: true };
  }
}

export function mergeBookmark(page: Bookmark, old: Bookmark, input: BookmarkDraft, mode: BookmarkMode) {
  const editing = mode === 'edit';

  page.savedAt = old.savedAt;
  page.tags = old.tags;
  if (old.daily) page.daily = old.daily;
  if (old.file) page.file = old.file;
  if (old.file && old.memo && input.memo === undefined) page.memo = old.memo;
  if (editing && input.fileCloudUrl !== undefined) {
    const url = normalizeFileCloudUrl(old.file, input.fileCloudUrl);
    if (url) page.fileCloudUrl = url;
  } else if (old.fileCloudUrl) page.fileCloudUrl = old.fileCloudUrl;

  if (old.attachments && (!editing || input.attachments === undefined)) page.attachments = old.attachments;
  if (old.social) page.social = old.social;
  // 再取得した候補で利用者が選んだ画像や「画像なし」の指定を置き換えない。
  if (old.url === page.url && old.pageImage !== undefined && (!editing || page.pageImage === undefined))
    page.pageImage = old.pageImage;
  else if (!editing && old.attachments && page.pageImage && isSocialThumbnailPage(page.url))
    delete page.pageImage;
  if (old.authorOverride !== undefined && (!editing || input.authorOverride === undefined)) {
    page.authorOverride = old.authorOverride;
  }
  if (old.avatarOverride && (!editing || input.avatarOverride === undefined)) {
    page.avatarOverride = old.avatarOverride;
  }
  if (!editing || input.youtubeChannel === undefined) {
    if (old.youtubeChannel !== undefined) page.youtubeChannel = old.youtubeChannel;
    else delete page.youtubeChannel;
  }

  if (old.textEdited || (editing && page.text !== old.text && isSocialBookmark(old))) page.textEdited = true;
  if (mode === 'capture' && old.textEdited) page.text = old.text;

  mergeWorkDetails(page, old, input, editing);
  mergePublicationDate(page, old, input, editing);
  if (editing) {
    // 最後の添付を外したうえでページ画像を選び直した場合は、新しい指定を残す。
    if (input.attachments !== undefined && (page.attachments || !input.pageImage || !page.pageImage))
      rememberCoverChoice(page, old.attachments);
    return;
  }

  // 自動取得で補えるのは初期タイトルと空欄。入力済みの内容は利用者のものを優先する。
  const defaultTitle = old.title === new URL(old.url).hostname || old.title === old.pixiv?.title;
  if (!defaultTitle) page.title = old.title;
  else if (page.pixiv?.title) page.title = page.pixiv.title;

  if (old.text) {
    const append = mode === 'append-description' && !old.text.includes(page.text);
    page.text = append ? old.text + '\n\n' + page.text : old.text;
  }
  if (old.memo) page.memo = old.memo;
}

// 保存時刻や記事本文は比較しない。記事本文はカードとは別に版を管理する。
export function sameBookmarkContent(page: Bookmark, old: Bookmark): boolean {
  return (
    page.title === old.title &&
    page.pageImage === old.pageImage &&
    page.text === old.text &&
    JSON.stringify(page.file) === JSON.stringify(old.file) &&
    page.fileCloudUrl === old.fileCloudUrl &&
    page.memo === old.memo &&
    page.authorOverride === old.authorOverride &&
    page.avatarOverride === old.avatarOverride &&
    page.youtubeChannel === old.youtubeChannel &&
    page.textEdited === old.textEdited &&
    (page.attachments === old.attachments ||
      JSON.stringify(page.attachments) === JSON.stringify(old.attachments)) &&
    page.postedAt === old.postedAt &&
    page.postedAtCleared === old.postedAtCleared &&
    JSON.stringify(page.nicoAuthor) === JSON.stringify(old.nicoAuthor) &&
    JSON.stringify(page.nicoTags) === JSON.stringify(old.nicoTags) &&
    JSON.stringify(page.instagram) === JSON.stringify(old.instagram) &&
    page.originalShortUrl === old.originalShortUrl &&
    JSON.stringify(page.social) === JSON.stringify(old.social) &&
    JSON.stringify(page.pixiv) === JSON.stringify(old.pixiv)
  );
}
