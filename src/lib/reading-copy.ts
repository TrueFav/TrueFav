import { ARTICLE_LIMIT, type ArticleText } from './article';
import { imageSrc, normalizeAttachments } from './attachments';
import { commitWrites, request } from './indexed-db';
import { libraryDatabase } from './profile-context';
import type { Favorite } from './types';

// オフライン用の控えはこのプロファイルの端末内だけで使う。
// posts・検索索引・同期キューには追加せず、保護プロファイルでは通常と同じ暗号化を通す。
export const readingCopyPrefix = 'reading-copy:';
export const readingCopyKey = (id: string) => readingCopyPrefix + id;
const copyKeys = new WeakMap<IDBDatabase, Promise<Set<IDBValidKey>>>();

export interface ReadingCopy {
  url: string;
  savedAt: string;
  revision: string;
  article?: ArticleText;
  image?: { url: string; data: string };
}

function matches(row: ReadingCopy | undefined, card: Favorite) {
  return row?.savedAt === card.savedAt && row.url === card.url ? row : undefined;
}

export async function readReadingCopy(card: Favorite) {
  if (card.trashedAt || card.deletedAt || card.purged) return;
  const meta = (await libraryDatabase()).transaction('meta').objectStore('meta');
  const copy = matches(await request(meta.get(readingCopyKey(card.id))), card);
  if (copy?.image) normalizeAttachments({ images: [copy.image] });
  return copy;
}

// 一覧の描き直しで画像ごとの読み出しを増やさない。本文や画像自体は保持しない。
export async function savedPreview(card: Favorite, candidates: readonly string[]) {
  try {
    const db = await libraryDatabase();
    let keys = copyKeys.get(db);
    if (!keys) {
      const range = IDBKeyRange.bound(readingCopyPrefix, readingCopyPrefix + '\uffff');
      const meta = db.transaction('meta').objectStore('meta');
      keys = request(meta.getAllKeys(range)).then((rows) => new Set(rows));
      copyKeys.set(db, keys);
    }
    if (!(await keys).has(readingCopyKey(card.id))) return;
    const image = (await readReadingCopy(card))?.image;
    if (image && candidates.includes(image.url)) return imageSrc(image);
  } catch {
    // キャッシュを読めない場合も、通常の表示機能を妨げない。
  }
}

type Addition = { article: ArticleText } | { image: { url: string; data: string } };

// 管理画面に渡すのは対象の版と容量、種別のみ。画像や本文を全件メモリに置かない。
export type ReadingInfo = {
  card: Favorite;
  revision: string;
  bytes: number;
  article: boolean;
  image: boolean;
};

export async function readingInventory(cards: readonly Favorite[]) {
  const byId = new Map(cards.map((card) => [card.id, card]));
  const store = (await libraryDatabase()).transaction('meta').objectStore('meta');
  const keys = await request(
    store.getAllKeys(IDBKeyRange.bound(readingCopyPrefix, readingCopyPrefix + '\uffff')),
  );
  const rows = new Map<string, ReadingInfo>();
  const encoder = new TextEncoder();
  for (let i = 0; i < keys.length; i += 12) {
    await Promise.all(
      keys.slice(i, i + 12).map(async (key) => {
        const card = byId.get(String(key).slice(readingCopyPrefix.length));
        if (!card || card.trashedAt || card.deletedAt || card.purged) return;
        const copy = matches(await request(store.get(key)), card);
        if (!copy) return;
        rows.set(card.id, {
          card,
          revision: copy.revision,
          bytes: encoder.encode(JSON.stringify(copy)).length,
          article: !!copy.article,
          image: !!copy.image,
        });
      }),
    );
  }
  return rows;
}

async function checkedCopy(tx: IDBTransaction, card: Favorite, revision: string | undefined) {
  const [current, copy] = await Promise.all([
    request<Favorite | undefined>(tx.objectStore('posts').get(card.id)),
    request<ReadingCopy | undefined>(tx.objectStore('meta').get(readingCopyKey(card.id))),
  ]);
  const previous = matches(copy, card);
  if (
    !current ||
    current.trashedAt ||
    current.deletedAt ||
    current.purged ||
    current.savedAt !== card.savedAt ||
    current.url !== card.url ||
    current.updatedAt !== card.updatedAt ||
    previous?.revision !== revision
  )
    throw new Error('Card or reading copy changed');
  return previous;
}

// 1件でも差し替わっていれば全体を取り消す。カード、検索用本文、添付画像は変更しない。
export async function removeReadingCopies(rows: readonly ReadingInfo[]) {
  if (!rows.length) return;
  const tx = (await libraryDatabase()).transaction(['posts', 'meta'], 'readwrite');
  await commitWrites(tx, async () => {
    for (const { card, revision } of rows) {
      await checkedCopy(tx, card, revision);
      tx.objectStore('meta').delete(readingCopyKey(card.id));
    }
  });
  copyKeys.delete(tx.db);
}

// 取得中にカードが変わった場合や、別画面で削除した控えを古い画面から復活させない。
export async function changeReadingCopy(card: Favorite, revision: string | undefined, add?: Addition) {
  const key = readingCopyKey(card.id);
  const tx = (await libraryDatabase()).transaction(['posts', 'meta'], 'readwrite');
  let next: ReadingCopy | undefined;
  await commitWrites(tx, async () => {
    const meta = tx.objectStore('meta');
    const previous = await checkedCopy(tx, card, revision);
    if (!add) {
      meta.delete(key);
      return;
    }
    if ('image' in add) normalizeAttachments({ images: [add.image] });
    if ('article' in add && (!add.article.text || add.article.text.length > ARTICLE_LIMIT))
      throw new Error('Invalid article');
    next = { ...previous, ...add, url: card.url, savedAt: card.savedAt, revision: crypto.randomUUID() };
    meta.put(next, key);
  });
  copyKeys.delete(tx.db);
  return next;
}
