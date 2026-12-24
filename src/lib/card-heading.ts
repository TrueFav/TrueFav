import { describeFile } from './file-card';
import { uiText } from './i18n';
import { isNoteUrl } from './note-url';
import { bookmarkCardTitle } from './pixiv';
import { postAuthor } from './post-details';
import { socialName } from './social';
import type { Favorite } from './types';

// 名前だけを表示する端末内の候補や操作ラベル用。本文はタイトルや外部への応答に転記しない。
export function noteLabel(post: Favorite) {
  const title = post.kind === 'bookmark' && post.title;
  if (title) return title;
  return (
    post.memo
      ?.trimStart()
      .match(/^[^\r\n]{1,90}/u)?.[0]
      .trimEnd() || uiText('メモ', 'My note')
  );
}

// headline は画面の見出し、title は項目を選ぶための表示名。編集には元の値を使う。
// URLの分類だけで決める。画像や投稿の取得、プラグインの起動は行わない。
export function cardHeading(post: Favorite) {
  const note = post.kind === 'bookmark' && isNoteUrl(post.url) ? post : undefined;
  const file = post.kind === 'bookmark' && !note ? describeFile(post) : undefined;
  const headline =
    post.kind === 'post'
      ? (postAuthor(post) || post.author.handle) + uiText('の投稿', '’s post')
      : (note?.title ?? file?.title ?? bookmarkCardTitle(post));

  // タイトルのないメモの内部URLやクラウドの共有キーを表示名にしない。
  return { note, file, headline, title: headline || (note ? noteLabel(note) : post.url) };
}

export function cardSource(post: Favorite, heading = cardHeading(post)) {
  if (heading.note) return uiText('メモ', 'Note');
  if (heading.file) return heading.file.source;
  if (post.kind === 'post') return 'X';
  if (post.social) return socialName(post.social.network);
  return new URL(post.url).hostname.replace(/^www\./, '');
}
