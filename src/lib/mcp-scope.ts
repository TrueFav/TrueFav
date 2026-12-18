import { domainTag, isSiteTag } from './domain-tags';
import { fileLink, isFileService } from './file-links';
import type { Favorite } from './types';
import { isNoteUrl } from './note-url';

// 以前のブックマークも URL で判断する。フォルダーや種類の分からない共有リンクも対象。
export function requiresFilePermission(post: Favorite) {
  return post.kind === 'bookmark' && (!!post.file || isFileService(post.url) || !!fileLink(post.url));
}

// 旧設定に files がなければ共有しない。
export function canShareCard(post: Favorite, files?: boolean, memos?: boolean) {
  if (post.deletedAt || post.trashedAt) return false;
  // 独立メモはタイトルやマイタグも含め、メモを許可した場合だけ対象にする。
  if (isNoteUrl(post.url)) return memos === true;
  return files === true || !requiresFilePermission(post);
}

// 設定画面の件数と実際の書き出しで、同じマイタグとファイルの許可を確認する。
export function matchesMcpTag(post: Favorite, tag: string, files?: boolean, memos?: boolean) {
  return post.tags.includes(tag) && !isSiteTag(tag, domainTag(post.url)) && canShareCard(post, files, memos);
}

// タグが空、または旧設定に all がないだけでは全件共有にしない。
export function matchesRemoteCard(
  post: Favorite,
  scope: { all?: true; tag: string; files?: boolean; memos?: boolean },
) {
  if (scope.all === true) return scope.tag === '' && canShareCard(post, scope.files, scope.memos);
  return scope.all === undefined && !!scope.tag && matchesMcpTag(post, scope.tag, scope.files, scope.memos);
}

// ファイルへの書き出しと MCP の検索で、同じ共有設定を使う。元のカードには変更を加えない。
export function sharedCard(post: Favorite, scope: { memos: boolean; images: boolean; files?: boolean }) {
  if (!canShareCard(post, scope.files, scope.memos)) return;
  const selected = { ...post };
  if (!scope.memos) delete selected.memo;

  // ファイルの共有を許可しても、クラウドへの副リンクと照合用ハッシュは渡さない。
  if (selected.kind === 'bookmark') {
    delete selected.fileCloudUrl;
    delete selected.pageImage;
    // 投稿者の表示名を共有する場合も、手動で登録したチャンネルのリンクは含めない。
    delete selected.youtubeChannel;
    // pixivの表示用URLはカードの表紙にだけ使う。
    if (selected.pixiv?.previewUrl) {
      selected.pixiv = { ...selected.pixiv };
      delete selected.pixiv.previewUrl;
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
  if (scope.images && post.attachments) {
    const { images, cover } = post.attachments;
    const shared = images.filter((image) => image.share === true);

    // 非公開の画像を取り除いた後で表紙の番号を振り直す。表紙自体が非公開なら番号も渡さない。
    const index = cover === undefined ? -1 : shared.indexOf(images[cover]);
    if (shared.length) selected.attachments = { images: shared, ...(index >= 0 && { cover: index }) };
  }

  return selected;
}
