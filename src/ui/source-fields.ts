import { uiText } from '../lib/i18n';
import { bodyLabel, isSocialBookmark, postAuthor, postText } from '../lib/post-details';
import type { Bookmark, Favorite } from '../lib/types';
import { safeUrl } from '../lib/validation';
import { el } from './elements';

// 投稿と一般ページの編集で共通。保存元の自動補完に手入力の変更だけを重ねる。
export function sourceFields(item?: Favorite, initialText = '') {
  const desc = el('textarea', 'text-input');
  desc.rows = 5;
  desc.maxLength = 100000;
  desc.placeholder = uiText('ページの説明を入力', 'Describe the page');
  desc.name = 'text';
  desc.value = item ? postText(item) : initialText;

  const creator = el('input', 'text-input');
  creator.name = 'author';
  creator.autocomplete = 'off';
  creator.maxLength = 300;
  creator.placeholder = uiText('表示名または @ユーザーネーム', 'Display name or @username');
  creator.value = item ? postAuthor(item) : '';
  const creatorLabel = el('label', 'bookmark-field', uiText('投稿者名', 'Author'));
  creatorLabel.append(creator);

  function changes() {
    const author = creator.value.trim();
    return {
      ...(!creator.disabled && author !== (item ? postAuthor(item) : '') ? { authorOverride: author } : {}),
      ...(desc.value !== (item ? postText(item) : '') ? { text: desc.value } : {}),
    };
  }
  return { desc, creator, creatorLabel, changes };
}

export function descriptionLabel(item: Favorite | undefined, url: string) {
  const social = item?.kind === 'post' || isSocialBookmark(item ?? { url });
  const label = social ? bodyLabel(url) : uiText('ページの概要', 'Summary');
  const placeholder = social
    ? label + uiText('を入力（任意）', ' (optional)')
    : uiText('ページの説明を入力', 'Describe the page');
  return { label, placeholder };
}

// 手で直した投稿の説明は、以降の自動補完で差し替えない。
export function socialTextEdited(item: Bookmark | undefined, url: string, text: string | undefined) {
  return (
    item?.textEdited ||
    (text !== undefined && isSocialBookmark(item ?? { url: safeUrl(url) }) ? (true as const) : undefined)
  );
}
