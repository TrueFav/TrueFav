import { articleDigest, unpack } from './article-search';
import { compare, decodeRecord, encodeBody } from './article-sync';
import { fileLink } from './file-links';
import { uiText } from './i18n';
import {
  articleSnapshot,
  commitArticleSync,
  notifyArticleChanges,
  readArticleForSync,
  supportsArticle,
  type ArticleVersion,
} from './repository';
import type { Bookmark, Favorite } from './types';
import { UserError } from './user-error';

type Row = Pick<ArticleVersion, 'id' | 'updatedAt' | 'digest'> & {
  format: 1;
  truncated?: boolean;
  gzip?: string;
};

function invalid() {
  return new UserError(
    uiText('保存先の記事本文を検証できませんでした。', 'Couldn’t verify the remote article.'),
  );
}

function conflict() {
  return new UserError(
    uiText(
      '記事本文の変更が競合しました。もう一度同期してください。',
      'Conflicting article changes. Try syncing again.',
    ),
  );
}

function eligible(post: Favorite): post is Bookmark {
  return supportsArticle(post) && !post.file && !fileLink(post.url);
}

export function profileArticleRow(post: Favorite, versions: Map<string, ArticleVersion>): Row | undefined {
  const version = versions.get(post.id);
  if (!version || !eligible(post)) return;
  const { updatedAt, digest } = version;
  if (post.deletedAt && digest !== null) throw conflict();
  return { format: 1, id: post.id, updatedAt, digest };
}

// 端末の索引・照合先・アカウント情報は送らない。本文がないページと、削除した本文を区別する。
export async function profileArticles(posts: Favorite[]): Promise<Row[]> {
  const versions = await articleSnapshot();
  const rows: Row[] = [];
  for (const post of posts) {
    const row = profileArticleRow(post, versions);
    if (!row) continue;
    const { id, digest } = row;
    if (digest !== null) {
      const content = await readArticleForSync(id);
      if (!content || content.index.id !== id) throw conflict();
      const text = await unpack(content.body);
      const { length, truncated } = content.index;
      if (!text || text.length !== length || (await articleDigest(text, truncated)) !== digest)
        throw conflict();
      row.truncated = truncated;
      row.gzip = await encodeBody(content.body);
    }
    rows.push(row);
  }
  return rows;
}

// 受信と検証後の本文だけを照合。初回でも、本文だけが変更された場合は送信する。
export function hasUnsentArticles(bodies: Row[], received: unknown[], posts: Favorite[] = []) {
  const local = new Map(bodies.map((row) => [row.id, row]));
  const known = new Set<string>();
  for (const raw of received) {
    const row = raw as Row;
    known.add(row.id);
    const body = local.get(row.id);
    if (body && compare(body, row) === 0) local.delete(row.id);
  }
  // 本文がない単独メモ等の削除を初めて受信した端末が、削除記録だけのために全件を送らない。
  for (const post of posts)
    if (post.deletedAt && !known.has(post.id) && local.get(post.id)?.digest === null) local.delete(post.id);
  return local.size > 0;
}

export async function receiveArticles(rows: unknown[], posts: Favorite[], alive: () => void) {
  alive();
  if (!rows.length) return;

  const pages = new Map(posts.filter(eligible).map((page) => [page.id, page]));
  const groups = new Map<string, unknown[]>();
  for (const row of rows) {
    const id = (row as Partial<Row> | null)?.id;
    if (typeof id !== 'string' || !/^web-[a-f0-9]{64}$/.test(id)) throw invalid();
    if (!pages.has(id)) continue;
    const group = groups.get(id) ?? [];
    group.push(row);
    groups.set(id, group);
  }

  const versions = await articleSnapshot();
  let changed = false;
  try {
    // 保存した端末の順序に依存しない。展開した本文は一度に1記事分だけ扱う。
    for (const [id, group] of groups) {
      const before = versions.get(id);
      let best: Awaited<ReturnType<typeof decodeRecord>> | undefined;
      for (const row of group) {
        alive();
        const incoming = await decodeRecord(id, row);
        if (!best || compare(incoming.version, best.version) > 0) best = incoming;
      }
      if (!best) continue;
      let { version, item } = best;
      const deletedAt = pages.get(id)!.deletedAt;
      if (deletedAt && version.digest !== null) {
        // 削除済みのカードは、他の端末に残っていた未来日時の本文でも復活させない。
        // 同時刻なら通常同期と同じ比較で削除が勝つ。
        version = {
          id,
          updatedAt: deletedAt > version.updatedAt ? deletedAt : version.updatedAt,
          digest: null,
        };
        item = null;
      }
      if (before && compare(before, version) >= 0) continue;
      const replacement = before?.digest === version.digest ? undefined : item;
      alive();
      if (!(await commitArticleSync(before, version, replacement))) throw conflict();
      if (replacement !== undefined) changed = true;
    }
  } finally {
    if (changed) notifyArticleChanges(true);
  }
  alive();
}
