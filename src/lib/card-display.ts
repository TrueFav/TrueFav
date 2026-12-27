import { attachmentSummary } from './attachment-summary';
import { isRepeatedLink, singleBodyLink } from './card-external';
import { cardHeading } from './card-heading';
import type { Favorite } from './types';

// 一覧と詳細で使う表示情報。外部通信や画像本体の読み出しは、許可と表示範囲を確認した画面側で行う。
export function cardDisplay(post: Favorite) {
  const heading = cardHeading(post);
  const bodyLink = heading.file ? undefined : singleBodyLink(post);
  return {
    ...heading,
    attachments: attachmentSummary(post),
    bodyLink,
    // 埋め込みが表示されたときに隠せるのは、元の URL と重複する部分だけ。
    titleIsUrl: heading.title === post.url,
    repeatedLink: !!bodyLink && isRepeatedLink(post, bodyLink),
  };
}
