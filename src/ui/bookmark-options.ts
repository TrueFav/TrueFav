import { articles } from '../integrations/articles';
import { presentationFor } from '../integrations/presentation';
import { describeFile } from '../lib/file-card';
import { uiText } from '../lib/i18n';
import { isPixivWorkBookmark } from '../lib/pixiv';
import { isSocialBookmark } from '../lib/post-details';
import { clipPost } from '../lib/social';
import type { Favorite } from '../lib/types';
import { isVideoPage } from '../lib/video-thumbnail';

export type BookmarkOptions = ReturnType<typeof bookmarkOptions>;

// サイト固有の表示を外した版でも、既存の投稿を一般記事として再取得しない。
// 本文・画像の編集可否は保存形式から決め、案内文だけを表示部品に任せる。
export function bookmarkOptions(
  item: Favorite | undefined,
  { web, demo, shared }: { web: boolean; demo: boolean; shared: boolean },
) {
  const current = item?.kind === 'bookmark' ? item : undefined;
  const file = current && describeFile(current);
  const tweet = item?.kind === 'post' ? item : undefined;
  const pixivWork = current && isPixivWorkBookmark(current);
  const media = current && clipPost(current.url);
  const socialPost = current && !pixivWork && !media && isSocialBookmark(current);

  const savedVideoImage = current?.pageImage && isVideoPage(current.url);
  const allowPageImage = !!(
    !demo &&
    !tweet &&
    !file &&
    !pixivWork &&
    (savedVideoImage || (!socialPost && !media && (web || current?.pageImage)))
  );

  function heading() {
    if (tweet) return uiText('投稿を編集', 'Edit post');
    if (file) return uiText('ファイル情報を編集', 'Edit file details');
    if (current) return uiText('ブックマークを編集', 'Edit bookmark');
    return shared ? uiText('共有されたリンクを保存', 'Save shared link') : uiText('URLを追加', 'Add URL');
  }

  function description() {
    if (tweet)
      return uiText(
        'TrueFavに保存した内容を編集します。Xの元の投稿には反映されません。',
        'Edit the copy in TrueFav. Your changes won’t affect the original post on X.',
      );
    if (!current) return addHelp(web, shared);
    const help = presentationFor(current.url)?.editorHelp?.();
    if (help) return help;

    if (media && !web)
      return uiText(
        '投稿ページで文章を選択し、右クリックから説明に追加できます。タイトルや説明、メモで検索できます。',
        'Select text on the post page and right-click to add it to the description. Search by title, description or notes.',
      );
    if (socialPost)
      return uiText(
        '投稿者名、アカウント名、本文、タイトル、メモで検索できます。',
        'Search by author, handle, post text, title or notes.',
      );
    return uiText(
      'タイトル・概要・メモは、あとから検索できます。',
      'Find this later by title, summary or notes.',
    );
  }

  return {
    item,
    current,
    tweet,
    file,
    socialPost,
    media,
    allowPageImage,
    article: !pixivWork && !media ? current : undefined,
    heading: heading(),
    description: description(),
  };
}

function addHelp(web: boolean, shared: boolean) {
  if (web && !shared)
    return uiText(
      'URLだけでも、リンクを1件含む文章ごとでも貼り付けられます。',
      'Paste a URL or text containing one link.',
    );
  return web || !articles.capture || !articles.search
    ? uiText(
        'URLだけでも保存できます。タイトルやメモは後から編集できます。',
        'The URL is enough. You can add a title and notes later.',
      )
    : uiText(
        '記事本文を検索するには、記事を開いて右クリックから保存してください。',
        'To search the article text, right-click the original page and save it.',
      );
}
