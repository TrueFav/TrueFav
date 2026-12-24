import { describeFile } from './file-card';
import { uiText } from './i18n';
import { isNoteUrl } from './note-url';
import { bookmarkCardTitle } from './pixiv';
import { postAuthor } from './post-details';
import { socialName } from './social';
import type { Favorite } from './types';

// 一覧・詳細・ウィジェットの表示用。編集開始時の原文には使わない。
// URLの分類だけで決める。画像や投稿の取得、プラグインの起動は行わない。
export function cardHeading(post: Favorite) {
  const note = post.kind === 'bookmark' && isNoteUrl(post.url) ? post : undefined;
  const file = post.kind === 'bookmark' && !note ? describeFile(post) : undefined;
  const title =
    post.kind === 'post'
      ? (postAuthor(post) || post.author.handle) + uiText('の投稿', '’s post')
      : (note?.title ?? file?.title ?? bookmarkCardTitle(post));

  // タイトルのないメモの内部URLやクラウドの共有キーを表示名にしない。
  return { note, file, title: title || (note ? uiText('メモ', 'Note') : post.url) };
}

export function cardSource(post: Favorite, heading = cardHeading(post)) {
  if (heading.note) return uiText('メモ', 'Note');
  if (heading.file) return heading.file.source;
  if (post.kind === 'post') return 'X';
  if (post.social) return socialName(post.social.network);
  return new URL(post.url).hostname.replace(/^www\./, '');
}
