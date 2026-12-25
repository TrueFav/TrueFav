// SNSのボタンから新しく保存するときの取得項目。再訪の補完は revisit/index.ts で選ぶ。
// 保存先のURL・ボタンの種類・確認画面の要否は本体が決める。
import { clipTabTitle, type SocialAuthor, type SocialNetwork } from '../lib/social';
import { hasPublicReader, type PublicNetwork } from '../lib/social-api';
import { publicationDate } from '../lib/publication';
import { youtubeTabTitle } from '../lib/youtube';
import { pixivInTab, type postInfoInTab, type videoThumbnailInTab } from '../lib/tab-metadata';
import type { BookmarkDraft } from '../lib/types';
import type { PublicPost } from './public-api';

export interface CapturePage {
  readonly network: SocialNetwork;
  readonly url: string;
  // 同じ投稿と確認できた場合だけ、保存用URLとタイトルを受け取る。
  readonly tab?: { readonly url: string; readonly title?: string };
  readonly cardDate?: string;
  readInfo(): ReturnType<typeof postInfoInTab>;
  readThumbnail(): ReturnType<typeof videoThumbnailInTab>;
  // 一覧から読む場合も、操作した文書内の同じ作品かを reader で照合する。
  readWork<T>(
    reader: (tabId: number, url: string, documentId?: string) => Promise<T>,
  ): Promise<T | undefined>;
  readPublicPost(): Promise<PublicPost | undefined>;
}

type Details = Partial<
  Pick<BookmarkDraft, 'title' | 'text' | 'postedAt' | 'pageImage' | 'pixiv' | 'nicoAuthor' | 'nicoTags'>
> & {
  author?: SocialAuthor;
};
type Reader = (page: CapturePage) => Promise<Details>;

// 投稿カードで日付が分かれば詳細ページを読まない。
async function postDate(page: CapturePage) {
  return page.cardDate ?? (await page.readInfo())?.postedAt;
}

async function publicPost(page: CapturePage) {
  const post = await page.readPublicPost();
  return {
    text: post?.text,
    author: post?.author,
    postedAt: publicationDate(post?.postedAt) ?? (await postDate(page)),
  };
}

async function pixiv(page: CapturePage) {
  const [postedAt, work] = await Promise.all([postDate(page), page.readWork(pixivInTab)]);
  return { postedAt, pixiv: work, title: work?.title };
}

async function youtube(page: CapturePage) {
  const [postedAt, pageImage] = await Promise.all([postDate(page), page.readThumbnail()]);
  return { postedAt, pageImage, title: youtubeTabTitle(page.url, page.tab) };
}

// 動画と静画は日付が判明済みでも投稿者と作品タグを取得する。
async function nicoWork(page: CapturePage) {
  const info = await page.readInfo();
  return {
    title: clipTabTitle(page.url, page.tab),
    nicoTags: info?.nicoTags,
    nicoAuthor: info?.nicoAuthor,
    pageImage: info?.pageImage,
    postedAt: page.cardDate ?? info?.postedAt,
  };
}

async function nicoVideo(page: CapturePage) {
  const [work, pageImage] = await Promise.all([nicoWork(page), page.readThumbnail()]);
  return { ...work, pageImage };
}

// 公開APIで取得するサイトと同じIDを登録すると、型検査で気付けるようにする。
const readers: Partial<Record<Exclude<SocialNetwork, PublicNetwork>, Reader>> = {
  youtube,
  pixiv,
  niconico: nicoVideo,
  seiga: nicoWork,
};

// 公開APIの登録は social-api.ts に集約する。固有処理のないサイトはリンクと日付だけで保存できる。
export async function captureDetails(page: CapturePage): Promise<Details> {
  if (hasPublicReader(page.network)) return publicPost(page);
  const read = readers[page.network];
  return read ? read(page) : { postedAt: await postDate(page) };
}
