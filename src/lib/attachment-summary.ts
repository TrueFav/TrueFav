import type { Favorite } from './types';

interface AttachmentSummary {
  count: number;
  bytes: number;
  cover?: number;
}

// 一覧のカードと同じ寿命の情報。DB、同期先、バックアップに概要だけのデータを保存しない。
const summaries = new WeakMap<Favorite, AttachmentSummary>();

export function attachmentSummary(post: Favorite): AttachmentSummary | undefined {
  const stored = summaries.get(post);
  if (stored) return stored;

  // デモや編集直後のカードは画像を直接持っている。
  const attachments = post.attachments;
  if (!attachments?.images.length) return;
  const { images, cover } = attachments;
  return {
    count: images.length,
    bytes: images.reduce((total, image) => total + image.data.length, 0),
    cover,
  };
}

export function libraryRow(post: Favorite): Favorite {
  if (!post.attachments) return post;

  const summary = attachmentSummary(post);
  const row = { ...post };
  delete row.attachments;
  if (summary) summaries.set(row, summary);
  return row;
}

// 詳細画面が表示時点の版を保持するときも、遅延読み込み中の画像の有無を失わないようにする。
// 添付そのものを複製せず、変更しない概要だけを同じ寿命で参照する。
export function copyLibraryRow(post: Favorite): Favorite {
  const copy = { ...post };
  const summary = summaries.get(post);
  if (summary) summaries.set(copy, summary);
  return copy;
}

export function hasDeferredImages(post: Favorite) {
  return summaries.has(post);
}
