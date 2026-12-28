import { articleDigest } from './article-search';
import { articleVersionKey, type ArticleVersion } from './article-store';
import { commitWrites, request } from './indexed-db';
import { libraryDatabase } from './profile-context';
import type { Favorite } from './types';

// 「続きから」の指定日時が変われば別の読書。本文・検索語・URLは記録しない。
export const readingPrefix = 'reading-position:';
export type ReadingPoint = {
  part: 'memo' | 'article';
  fraction: number;
  character?: number;
};
type Card = Pick<Favorite, 'id' | 'url' | 'memo' | 'savedAt' | 'updatedAt' | 'daily'>;
type StoredPoint = ReadingPoint & {
  savedAt: string;
  updatedAt: string;
  resume: string;
  articleAt?: string;
  articleDigest?: string;
  target?: string;
};

// 表示名・タグの更新では読んでいた本文は変わらない。記事は別に保存された版も照合する。
function readingTarget(card: Card, part: ReadingPoint['part']) {
  return articleDigest(JSON.stringify([card.id, card.url, part, part === 'memo' ? card.memo : null]), false);
}

async function articleStamp(meta: IDBObjectStore, id: string) {
  const version = await request<ArticleVersion | undefined>(meta.get(articleVersionKey(id)));
  return { articleAt: version?.updatedAt, articleDigest: version?.digest ?? undefined };
}

// 開いているうちに別端末から新しい記事が届いた場合、古い画面の位置は書かない。
export async function articleAtOpen(id: string) {
  const db = await libraryDatabase();
  return articleStamp(db.transaction('meta').objectStore('meta'), id);
}

function valid(point: ReadingPoint) {
  return (
    (point.part === 'memo' || point.part === 'article') &&
    Number.isFinite(point.fraction) &&
    point.fraction >= 0 &&
    point.fraction <= 1 &&
    (point.character === undefined || (Number.isSafeInteger(point.character) && point.character >= 0))
  );
}

export async function readPosition(card: Card) {
  if (!card.daily?.resume) return;
  const db = await libraryDatabase();
  const meta = db.transaction('meta').objectStore('meta');
  const row = await request<StoredPoint | undefined>(meta.get(readingPrefix + card.id));
  if (!row || row.savedAt !== card.savedAt || row.resume !== card.daily.resume || !valid(row)) return;
  if (row.part === 'article') {
    const current = await articleStamp(meta, card.id);
    if (row.articleAt !== current.articleAt || (row.target && row.articleDigest !== current.articleDigest))
      return;
  }
  // 照合値のない旧版は以前と同じ版だけを復元する。
  if (
    row.target === undefined
      ? row.updatedAt !== card.updatedAt
      : row.target !== (await readingTarget(card, row.part))
  )
    return;
  return { part: row.part, fraction: row.fraction, character: row.character };
}

export function clearReadingPosition(meta: IDBObjectStore, id: string) {
  meta.delete(readingPrefix + id);
}

// 古い詳細画面から遅れて届いた位置を、解除・編集・再保存後のカードに付けない。
export async function savePosition(
  card: Card,
  point: ReadingPoint | null,
  opened?: Awaited<ReturnType<typeof articleAtOpen>>,
) {
  const { id, savedAt, updatedAt } = card;
  const resume = card.daily?.resume;
  if (!resume || (point && !valid(point))) return;
  const db = await libraryDatabase();
  // 非同期の照合値計算は書き込み取引を開始する前に済ませる。
  const target = point && (await readingTarget(card, point.part));
  const tx = db.transaction(['posts', 'meta'], 'readwrite');
  await commitWrites(tx, async () => {
    const current = await request<Favorite | undefined>(tx.objectStore('posts').get(id));
    if (
      !current ||
      current.deletedAt ||
      current.trashedAt ||
      current.purged ||
      current.savedAt !== savedAt ||
      current.url !== card.url ||
      (point?.part !== 'article' && current.memo !== card.memo) ||
      (!point && current.updatedAt !== updatedAt) ||
      current.daily?.resume !== resume
    )
      return;
    const meta = tx.objectStore('meta');
    if (!point || !target) return clearReadingPosition(meta, id);
    const { part, fraction, character } = point;
    const article = part === 'article' ? await articleStamp(meta, id) : undefined;
    if (
      article &&
      opened &&
      (article.articleAt !== opened.articleAt || article.articleDigest !== opened.articleDigest)
    )
      return;
    meta.put(
      {
        savedAt,
        updatedAt: current.updatedAt,
        resume,
        part,
        fraction,
        character,
        ...article,
        target,
      } satisfies StoredPoint,
      readingPrefix + id,
    );
  });
}
