import type { Bookmark } from './types';

// 再訪の判定に必要な情報だけを渡す。メモ・マイタグ・添付画像は含めない。
// 入れ子の配列もコピーし、判定中の変更が元のカードに残らないようにする。
export function revisitCard(page: Bookmark) {
  return structuredClone({
    kind: page.kind,
    id: page.id,
    url: page.url,
    savedAt: page.savedAt,
    updatedAt: page.updatedAt,
    postedAt: page.postedAt,
    postedAtCleared: page.postedAtCleared,
    hasText: !!page.text,
    textEdited: page.textEdited,
    usesDefaultTitle: page.title === new URL(page.url).hostname,
    authorCleared: page.authorOverride === '',
    hasAttachments: !!page.attachments,
    hasFile: !!page.file,
    pageImage: page.pageImage,
    social: page.social,
    pixiv: page.pixiv,
    nicoAuthor: page.nicoAuthor,
  });
}

export type RevisitCard = Readonly<ReturnType<typeof revisitCard>>;

// 型が一致しても余分な項目を含むことがあるため、書き込み時に差分のキーを絞る。
const detailFields = ['title', 'text', 'social', 'postedAt', 'pageImage', 'pixiv', 'nicoAuthor'] as const;
type BookmarkDetails = Partial<Pick<Bookmark, (typeof detailFields)[number]>>;

export function withBookmarkDetails(page: Bookmark, details: BookmarkDetails) {
  const fields = detailFields.filter((key) => Object.hasOwn(details, key) && details[key] !== page[key]);
  if (!fields.length) return;
  const changes = Object.fromEntries(fields.map((key) => [key, details[key]]));
  return { ...page, ...changes };
}

// needs は取得前と保存直前の2回使う。apply は変更がなければ undefined を返す。
export interface DetailUpdate<T> {
  urls: readonly string[];
  needs(page: RevisitCard): boolean;
  read(): Promise<T | undefined>;
  apply(page: RevisitCard, value: T): BookmarkDetails | undefined;
  signal?: AbortSignal;
}
