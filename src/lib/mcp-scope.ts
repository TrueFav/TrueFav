import { domainTag, isSiteTag } from './domain-tags';
import { dropboxReferenceId, fileLink, isFileService } from './file-links';
import type { Bookmark, Favorite } from './types';
import { artworkGranted, artworkSharingId, type ArtworkScope } from './phixiv';
import { isNoteUrl } from './note-url';

// 承認前の新規カードも、保存済みカードと同じ項目で共有の可否を判定する。
type ScopeCard = Pick<Favorite, 'kind' | 'url' | 'tags' | 'deletedAt' | 'trashedAt'> & Pick<Bookmark, 'file'>;
export type SplitOptions = { fullMemos: boolean; articles: boolean };
export type SharingScope = {
  all?: true;
  tag: string;
  files?: boolean;
  memos?: boolean;
  split?: SplitOptions;
  longChecklist?: true;
};

// 検索索引と承認画面と保存時に、同じ抜粋上限で置き換えの可否を決める。
export const excerpt = 2000;
export const splitExcerpt = 240;
export const sharedMemoLimit = 100_000;
export function memoFitsIndex(post: Pick<Favorite, 'memo'>, scope: SharingScope) {
  return (post.memo?.length ?? 0) <= (scope.split ? splitExcerpt : excerpt);
}

// チェックは共有済みの全文を照合できる場合に限り、検索用の抜粋より先も操作できる。
// 共有の許可・対象カード・チェック欄の有無は呼び出し元で別に確認する。
export function memoFitsChecklist(post: Pick<Favorite, 'memo'>, scope: SharingScope) {
  if (!scope.split || scope.longChecklist !== true) return memoFitsIndex(post, scope);
  return (post.memo?.length ?? 0) <= (scope.split.fullMemos ? sharedMemoLimit : excerpt);
}

// 以前のブックマークも URL で判断する。フォルダーや種類の分からない共有リンクも対象。
export function requiresFilePermission(post: ScopeCard) {
  return post.kind === 'bookmark' && (!!post.file || isFileService(post.url) || !!fileLink(post.url));
}

// 旧設定に files がなければ共有しない。
export function canShareCard(post: ScopeCard, files?: boolean, memos?: boolean) {
  if (post.deletedAt || post.trashedAt || dropboxReferenceId(post.url)) return false;
  // 独立メモはタイトルやマイタグも含め、メモを許可した場合だけ対象にする。
  if (isNoteUrl(post.url)) return memos === true;
  return files === true || !requiresFilePermission(post);
}

// 設定画面の件数と実際の書き出しで、同じマイタグとファイルの許可を確認する。
export function matchesMcpTag(post: ScopeCard, tag: string, files?: boolean, memos?: boolean) {
  return post.tags.includes(tag) && !isSiteTag(tag, domainTag(post.url)) && canShareCard(post, files, memos);
}

// タグが空、または旧設定に all がないだけでは全件共有にしない。
export function matchesRemoteCard(post: ScopeCard, scope: SharingScope) {
  if (scope.all === true) return scope.tag === '' && canShareCard(post, scope.files, scope.memos);
  return scope.all === undefined && !!scope.tag && matchesMcpTag(post, scope.tag, scope.files, scope.memos);
}

// 本人が選んだタグで共有できる場合だけ追加する。メモやファイルの許可は変更しない。
export function canAddMcpTag(post: ScopeCard, scope: SharingScope, tag: string) {
  if (!tag || tag !== scope.tag || tag.length > 80 || tag !== tag.trim().normalize('NFC')) return false;
  if (scope.all !== undefined || post.tags.length >= 32 || post.tags.includes(tag)) return false;
  return matchesMcpTag({ ...post, tags: [...post.tags, tag] }, tag, scope.files, scope.memos);
}

// ファイルへの書き出しと MCP の検索で、同じ共有設定を使う。元のカードには変更を加えない。
export function sharedCard(
  post: Favorite,
  scope: ArtworkScope & { memos: boolean; images: boolean; files?: boolean },
) {
  if (!canShareCard(post, scope.files, scope.memos)) return;
  const selected = { ...post };
  // 未許可の作品は書誌情報と元のURLだけ。メモや概要内のリンクも外す。
  const metadataOnly = !!artworkSharingId(post) && !artworkGranted(post, scope);
  if (!scope.memos || metadataOnly) delete selected.memo;
  if (metadataOnly) {
    selected.text = '';
    delete selected.notePath;
    delete selected.noteAliases;
  }
  // メモを共有してもリンク先まで共有したことにはならない。内部IDや参照の一覧は渡さない。
  delete selected.noteLinks;
  // あとで読む、リマインダー、続きから、日誌の日付は AI の検索用に書き出さない。
  delete selected.daily;

  // ファイルの共有を許可しても、クラウドへの副リンクと照合用ハッシュは渡さない。
  if (selected.kind === 'bookmark') {
    // 投稿URLだけを共有し、端末でのコピー用に残した短縮URLは含めない。
    delete selected.originalShortUrl;
    delete selected.fileCloudUrl;
    delete selected.pageImage;
    // 投稿者の表示名を共有する場合も、手動で登録したチャンネルのリンクは含めない。
    delete selected.youtubeChannel;
    // pixivの表示用URLはカードの表紙にだけ使う。
    if (selected.pixiv?.previewUrl || selected.pixiv?.coverSource) {
      selected.pixiv = { ...selected.pixiv };
      delete selected.pixiv.previewUrl;
      delete selected.pixiv.coverSource;
      if (!Object.keys(selected.pixiv).length) delete selected.pixiv;
    }
    if (selected.file) {
      const { name, size, modified } = selected.file;
      selected.file = { name, size, modified };
    }
  }

  // 投稿者アイコンは画像共有の対象外。自動取得の URL も共有用のコピーから外す。
  delete selected.avatarOverride;
  if (selected.kind === 'post') {
    const { name, handle } = selected.author;
    selected.author = { name, handle };
  }

  delete selected.attachments;
  if (!metadataOnly && scope.images && post.attachments) {
    const { images, cover } = post.attachments;
    const shared = images.filter((image) => image.share === true);

    // 非公開の画像を取り除いた後で表紙の番号を振り直す。表紙自体が非公開なら番号も渡さない。
    const index = cover === undefined ? -1 : shared.indexOf(images[cover]);
    if (shared.length) selected.attachments = { images: shared, ...(index >= 0 && { cover: index }) };
  }

  return selected;
}
