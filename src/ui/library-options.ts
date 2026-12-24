import { uiText } from '../lib/i18n';
import { journalFilterLabel } from '../lib/journal-filter';
import type { Query } from '../lib/types';
import type { IconName } from './elements';

interface KindFilter {
  kind: NonNullable<Query['kind']>;
  label: string;
  icon?: IconName;
  hint?: string;
}

export function kindFilters(): KindFilter[] {
  return [
    { kind: 'all', label: uiText('すべて', 'All') },
    {
      kind: 'articles',
      label: uiText('記事', 'Articles'),
      icon: 'memo',
      hint: uiText(
        'noteの記事や、検索用に記事本文を保存したWebページ',
        'Articles on note.com and pages with saved article text',
      ),
    },
    {
      kind: 'files',
      label: uiText('ファイル', 'Files'),
      icon: 'file',
      hint: uiText('クラウドのファイルリンクと端末のファイル', 'Cloud file links and local files'),
    },
    {
      kind: 'image',
      label: uiText('画像', 'Images'),
      icon: 'image',
      hint: uiText(
        '画像を添付したカード、画像付きのX投稿、pixivのイラスト・マンガ、ニコニコ静画、TikTokの写真、Instagramの通常投稿',
        'Cards with images, illustrated posts, pixiv art and manga, Niconico Seiga and photo posts',
      ),
    },
    {
      kind: 'video',
      label: uiText('動画', 'Videos'),
      icon: 'play',
      hint: uiText(
        '動画付きのX投稿、YouTube、ニコニコ動画、TikTokの動画、Instagramのリール・動画',
        'Video posts, YouTube, Niconico Video, TikTok and Instagram Reels',
      ),
    },
    {
      kind: 'links',
      label: uiText('リンクあり', 'Links'),
      icon: 'link',
      hint: uiText('本文や説明文に別のリンクがある投稿・動画', 'Posts or videos containing another link'),
    },
    {
      kind: 'text',
      label: uiText('テキスト', 'Text'),
      icon: 'text',
      hint: uiText('画像・動画・リンクのない投稿、pixivの小説', 'Text-only posts and pixiv novels'),
    },
  ];
}

export function librarySorts(): [NonNullable<Query['sort']>, string][] {
  return [
    ['saved-desc', uiText('保存が新しい順', 'Recently saved')],
    ['saved-asc', uiText('保存が古い順', 'Oldest saved')],
    ['posted-desc', uiText('投稿・公開が新しい順', 'Newest published')],
    ['posted-asc', uiText('投稿・公開が古い順', 'Oldest published')],
  ];
}

// 保存名の候補と確認欄には、検索に使う文字と絞り込みだけを表示する。
export function describeSearch(q: Query) {
  return [
    q.text?.trim(),
    q.journal && journalFilterLabel(q.journal),
    q.author?.label,
    q.sourceSite,
    ...(q.tags ?? []).map((tag) => '#' + tag),
    q.workTag && q.workTag.site + ' #' + q.workTag.name,
    (q.untagged || q.kind === 'untagged') && uiText('未整理', 'Untagged'),
    q.kind !== 'all' && kindFilters().find(({ kind }) => kind === q.kind)?.label,
    librarySorts().find(([value]) => value === (q.sort ?? 'saved-desc'))?.[1],
  ].filter((s): s is string => !!s);
}
