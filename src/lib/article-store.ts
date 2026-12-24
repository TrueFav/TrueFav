import type { ArticleBody, ArticleIndex, PreparedArticle } from './article-search';
import { bookmarkId } from './bookmark';
import { isManualOnlyUrl } from './domain-tags';
import { isFileService } from './file-links';
import { commitWrites, request } from './indexed-db';
import { localFileUrl, nextDate } from './library-record';
import { isNoteUrl } from './note';
import { isSocialBookmark } from './post-details';
import { libraryDatabase as db } from './profile-context';
import { getMeta, notify, prefixRange } from './repository-state';
import type { Bookmark, Favorite, Settings } from './types';

// 記事本文の版は独立している。タグの編集やカードの同期では本文を変更せず、
// 検索用の索引は各端末で作り直す。
const indexPrefix = 'article-index:';
const bodyPrefix = 'article-body:';
const versionPrefix = 'article-version:';
export const articleChangeKey = 'truefav:article-change';

export interface ArticleVersion {
  id: string;
  updatedAt: string;
  digest: string | null; // オフライン時も含め、削除した本文は null で記録する。
  // confirmed は同期済みの版、base は端末で編集を始める直前の同期済みの版。
  confirmed?: { account: string; etag: string };
  base?: { account: string; etag: string };
}

function dropBody(local: IDBObjectStore, id: string) {
  local.delete(indexPrefix + id);
  local.delete(bodyPrefix + id);
}

function putBody(local: IDBObjectStore, item: PreparedArticle) {
  local.put(item.index, indexPrefix + item.index.id);
  local.put(item.body, bodyPrefix + item.index.id);
}

// 本文だけの変更はカードの送信待ちに入らない。別タブからの変更も見つけられるよう
// 一括削除・復元を含め、本文を変更したトランザクションごとに一度だけ印を更新する。
const articleChanges = new WeakSet<IDBTransaction>();
function noteArticleChange(tx: IDBTransaction) {
  if (articleChanges.has(tx)) return;
  tx.objectStore('meta').put(crypto.randomUUID(), articleChangeKey);
  articleChanges.add(tx);
}

export function articleChangeStamp() {
  return getMeta<string>(articleChangeKey);
}

export async function changeArticle(
  tx: IDBTransaction,
  id: string,
  item?: PreparedArticle,
  deletedAt?: string,
) {
  const local = tx.objectStore('meta');
  const previous: ArticleVersion | undefined = await request(local.get(versionPrefix + id));
  const digest = item?.digest ?? null;
  if (previous?.digest === digest) return;

  const updatedAt =
    deletedAt && (!previous || previous.updatedAt < deletedAt) ? deletedAt : nextDate(previous?.updatedAt);
  if (item) putBody(local, item);
  else dropBody(local, id);

  // 未送信のまま何度編集しても、比較の基準は最後に同期した版のままにする。
  const base = previous?.confirmed ?? previous?.base;
  local.put({ id, updatedAt, digest, base } satisfies ArticleVersion, versionPrefix + id);
  noteArticleChange(tx);
  return updatedAt;
}

export async function articleSnapshot() {
  const store = (await db()).transaction('meta').objectStore('meta');
  const rows: ArticleVersion[] = await request(store.getAll(prefixRange(versionPrefix)));
  return new Map(rows.map((row) => [row.id, row]));
}

// 本文の有無はURLや版記録から推測しない。表示に必要な本文と索引をキーだけで照合する。
export async function readableArticleIds() {
  const store = (await db()).transaction('meta').objectStore('meta');
  const [bodies, indexes] = await Promise.all([
    request(store.getAllKeys(prefixRange(bodyPrefix))),
    request(store.getAllKeys(prefixRange(indexPrefix))),
  ]);
  const indexed = new Set(indexes);
  const result = new Set<string>();
  for (const key of bodies) {
    const id = String(key).slice(bodyPrefix.length);
    if (indexed.has(indexPrefix + id)) result.add(id);
  }
  return result;
}

export async function readArticleForSync(id: string) {
  const store = (await db()).transaction('meta').objectStore('meta');
  const [index, body]: [ArticleIndex | undefined, ArticleBody | undefined] = await Promise.all([
    request(store.get(indexPrefix + id)),
    request(store.get(bodyPrefix + id)),
  ]);
  return index && body ? { index, body } : undefined;
}

export function supportsArticle(page: Favorite): page is Bookmark {
  return (
    page.kind === 'bookmark' &&
    !page.url.startsWith(localFileUrl) &&
    !isNoteUrl(page.url) &&
    !isSocialBookmark(page)
  );
}

// 取り込みの取り消しとバックアップからの復元では、本文の削除記録も既存の版として扱う。
export function articleVersionKey(id: string) {
  return versionPrefix + id;
}

// バックアップではカードを読んだ取引の中で、本文・索引・版の組を取り出す。
export async function readBackupArticle(store: IDBObjectStore, id: string) {
  const [version, index, body]: [ArticleVersion?, ArticleIndex?, ArticleBody?] = await Promise.all([
    request(store.get(versionPrefix + id)),
    request(store.get(indexPrefix + id)),
    request(store.get(bodyPrefix + id)),
  ]);
  return { version, index, body };
}

// 同じ取引で未登録と確認した本文だけを、バックアップに記録された時刻で戻す。
export function restoreArticle(
  tx: IDBTransaction,
  id: string,
  updatedAt: string,
  item: PreparedArticle | null,
) {
  const meta = tx.objectStore('meta');
  if (item) putBody(meta, item);
  meta.put({ id, updatedAt, digest: item?.digest ?? null } satisfies ArticleVersion, versionPrefix + id);
  noteArticleChange(tx);
}

// 自動削除と一緒に作った本文の削除記録だけを取り消し、同期先から本文を取り直す。
export async function undoExpiredArticle(tx: IDBTransaction, id: string, expiredAt: string) {
  const meta = tx.objectStore('meta');
  const key = versionPrefix + id;
  const version = await request<ArticleVersion | undefined>(meta.get(key));
  if (version?.digest === null && version.updatedAt === expiredAt) meta.delete(key);
}

// 通信中に再取得・削除した本文を同期済みにしないよう、書き込み時に元の版を確認する。
export async function commitArticleSync(
  before: ArticleVersion | undefined,
  next: ArticleVersion,
  replacement?: PreparedArticle | null,
): Promise<boolean> {
  const tx = (await db()).transaction(['posts', 'meta'], 'readwrite');
  const local = tx.objectStore('meta');
  const current: ArticleVersion | undefined = await request(local.get(versionPrefix + next.id));
  const page: Favorite | undefined = await request(tx.objectStore('posts').get(next.id));

  if (
    current?.updatedAt !== before?.updatedAt ||
    current?.digest !== before?.digest ||
    page?.kind !== 'bookmark' ||
    page.url.startsWith(localFileUrl) ||
    isNoteUrl(page.url) ||
    (page.deletedAt && next.digest)
  ) {
    return false;
  }

  // undefined なら版の記録だけを更新し、null の場合に限り本文を消す。
  await commitWrites(tx, () => {
    if (replacement) putBody(local, replacement);
    if (replacement === null) dropBody(local, next.id);
    local.put(next, versionPrefix + next.id);
  });
  return true;
}

export function notifyArticleChanges(received = false) {
  notify(undefined, received);
}

const revisitKey = 'article-revisit-origins';

export async function listRevisitSites(): Promise<string[]> {
  return ((await getMeta<string[]>(revisitKey)) ?? []).filter(
    (site) => !isManualOnlyUrl(site) && !isFileService(site),
  );
}

export async function setRevisitSite(origin: string, enabled: boolean) {
  if (enabled && (isManualOnlyUrl(origin) || isFileService(origin))) return;

  const tx = (await db()).transaction('meta', 'readwrite');
  await commitWrites(tx, async () => {
    const store = tx.objectStore('meta');
    const sites = new Set<string>(await request(store.get(revisitKey)));
    if (enabled) sites.add(origin);
    else sites.delete(origin);

    store.put([...sites], revisitKey);
  });
  notify();
}

// 再訪したページだけを調べる。一覧全体や記事本文を毎回読み込まない。
export async function revisitTarget(url: string) {
  if (isManualOnlyUrl(url) || isFileService(url)) return;
  const origin = new URL(url).origin;
  if (!(await listRevisitSites()).includes(origin)) return;

  const id = await bookmarkId(url);
  const tx = (await db()).transaction(['posts', 'meta']);
  const store = tx.objectStore('meta');
  const [page, version, index, settings]: [Favorite?, ArticleVersion?, ArticleIndex?, Settings?] =
    await Promise.all([
      request(tx.objectStore('posts').get(id)),
      request(store.get(versionPrefix + id)),
      request(store.get(indexPrefix + id)),
      request(store.get('settings')),
    ]);

  // 本文を明示的に削除したページは、再訪しても自動取得しない。
  if (
    !page ||
    !supportsArticle(page) ||
    page.deletedAt ||
    page.trashedAt ||
    page.url !== url ||
    version?.digest === null ||
    settings?.indexArticles === false
  )
    return;
  return { id, url, origin, savedAt: page.savedAt, previous: version, length: index?.length ?? 0 };
}

export async function replaceOnRevisit(
  target: NonNullable<Awaited<ReturnType<typeof revisitTarget>>>,
  item: PreparedArticle,
) {
  // 極端に短くなった本文は、ログイン画面や読み込み途中の可能性があるので採用しない。
  if (
    item.index.id !== target.id ||
    target.previous?.digest === item.digest ||
    item.index.length < target.length * 0.6 ||
    (item.index.truncated && item.index.length < target.length)
  )
    return false;

  // 取得中に他のタブで編集や自動更新の停止があれば、そちらを優先する。
  const tx = (await db()).transaction(['posts', 'meta'], 'readwrite');
  const store = tx.objectStore('meta');
  const [page, current, sites, settings]: [Favorite?, ArticleVersion?, string[]?, Settings?] =
    await Promise.all([
      request(tx.objectStore('posts').get(target.id)),
      request(store.get(versionPrefix + target.id)),
      request(store.get(revisitKey)),
      request(store.get('settings')),
    ]);
  if (
    page?.kind !== 'bookmark' ||
    page.deletedAt ||
    page.trashedAt ||
    page.savedAt !== target.savedAt ||
    current?.updatedAt !== target.previous?.updatedAt ||
    current?.digest !== target.previous?.digest ||
    settings?.indexArticles === false ||
    !sites?.includes(target.origin)
  ) {
    return false;
  }

  await commitWrites(tx, async () => {
    await changeArticle(tx, target.id, item);
  });
  notify();
  return true;
}

export async function listArticleIndexes(): Promise<Map<string, ArticleIndex>> {
  const d = await db();
  const rows: ArticleIndex[] = await request(
    d.transaction('meta').objectStore('meta').getAll(prefixRange(indexPrefix)),
  );
  return new Map(rows.map((entry) => [entry.id, entry]));
}

export async function readArticleBodies(ids: string[]): Promise<(ArticleBody | undefined)[]> {
  const store = (await db()).transaction('meta').objectStore('meta');
  return Promise.all(ids.map((id) => request(store.get(bodyPrefix + id))));
}

export async function clearArticleIndex(): Promise<void> {
  const tx = (await db()).transaction(['posts', 'meta'], 'readwrite');
  const keys = await request(tx.objectStore('meta').getAllKeys(prefixRange(indexPrefix)));

  // ゴミ箱のカードは、後で本文ごと復元できるように残す。
  await commitWrites(tx, async () => {
    await Promise.all(
      keys.map(async (key) => {
        const id = String(key).slice(indexPrefix.length);
        const page = await request<Favorite | undefined>(tx.objectStore('posts').get(id));
        if (!page?.trashedAt) await changeArticle(tx, id);
      }),
    );
  });

  notify();
}
