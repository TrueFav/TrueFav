import { UserError } from './user-error';
import { uiText } from './i18n';
import type { Remote } from 'remotestoragejs/release/types/remote';
import { ARTICLE_LIMIT } from './article';
import {
  articleDigest,
  prepareArticle,
  unpack,
  type ArticleBody,
  type PreparedArticle,
} from './article-search';
import {
  articleSnapshot,
  commitArticleSync,
  notifyArticleChanges,
  readArticleForSync,
  supportsArticle,
  type ArticleVersion,
} from './repository';
import type { Bookmark, Favorite } from './types';

type Store = Pick<Remote, 'get' | 'put'>;
type Version = Omit<ArticleVersion, 'confirmed' | 'base'>;

const folder = '/truefav/articles/';
const invalid = () =>
  new UserError(uiText('保存先の記事本文を検証できませんでした。', 'Couldn’t verify the remote article.'));

// 保存済みの圧縮データはそのまま使い、文字列のときだけ gzip で圧縮する。
export async function encodeBody(body: ArticleBody): Promise<string> {
  const bytes =
    typeof body === 'string'
      ? new Uint8Array(
          await new Response(
            new Blob([body]).stream().pipeThrough(new CompressionStream('gzip')),
          ).arrayBuffer(),
        )
      : body;

  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

export async function decodeRecord(
  id: string,
  raw: unknown,
): Promise<{ version: Version; item: PreparedArticle | null }> {
  if (typeof raw === 'string') {
    if (raw.length > 220_000) throw invalid();
    raw = JSON.parse(raw);
  }
  if (!raw || typeof raw !== 'object') throw invalid();

  const { format, id: key, updatedAt, digest, truncated, gzip } = raw as Record<string, unknown>;
  if (
    format !== 1 ||
    key !== id ||
    typeof updatedAt !== 'string' ||
    updatedAt.length !== 24 ||
    !Number.isFinite(Date.parse(updatedAt)) ||
    new Date(updatedAt).toISOString() !== updatedAt
  )
    throw invalid();

  // 本文の削除は、削除日時と digest が null の記録で他端末に伝える。
  if (digest === null && gzip === undefined) return { version: { id, updatedAt, digest }, item: null };
  if (
    typeof digest !== 'string' ||
    !/^[a-f0-9]{64}$/.test(digest) ||
    typeof truncated !== 'boolean' ||
    typeof gzip !== 'string' ||
    !gzip ||
    gzip.length > 210_000
  )
    throw invalid();

  // 展開した本文からこの端末用の検索索引を作り、元の内容と一致するか確かめる。
  const text = await unpack(Uint8Array.from(atob(gzip), (c) => c.charCodeAt(0)));
  if (!text || text.length > ARTICLE_LIMIT) throw invalid();
  const item = await prepareArticle(id, { text, truncated });
  if (digest !== item.digest) throw invalid();
  return { version: { id, updatedAt, digest }, item };
}

// タグの編集で記事本文の新旧が逆転しないよう、本文独自の更新日時を使う。
// 同時刻なら削除を優先し、どちらも本文がある場合はハッシュの順で決める。
export function compare(a: Version, b: Version) {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? -1 : 1;
  if (a.digest === b.digest) return 0;
  if (a.digest === null) return 1;
  if (b.digest === null) return -1;
  return a.digest < b.digest ? -1 : 1;
}

export interface ArticleProgress {
  done: number;
  total?: number;
  sending: number;
  receiving: number;
}

export async function syncArticles(
  remote: Store,
  account: string,
  records: Favorite[],
  alive: () => void,
  progress?: (value: ArticleProgress) => void,
) {
  const pages = records.filter(supportsArticle);
  if (!pages.length) return;

  let changed = false;
  try {
    // 競合したら、双方の版を取り直してからやり直す。
    for (let attempt = 0; attempt < 3; attempt++) {
      alive();
      const status: ArticleProgress = { done: 0, sending: 0, receiving: 0 };
      progress?.({ ...status });
      const versions = await articleSnapshot();
      const listing = await remote.get(folder);
      alive();

      // 初回同期では、記事フォルダーがまだ存在しないことがある。
      if (
        listing.statusCode !== 404 &&
        (listing.statusCode !== 200 || !listing.body || typeof listing.body !== 'object')
      ) {
        throw new UserError(
          uiText('同期先の記事一覧を取得できませんでした。', 'Couldn’t list remote articles.'),
        );
      }
      const entries = listing.statusCode === 404 ? {} : (listing.body as Record<string, { ETag?: string }>);
      let retry = false;

      // 同じ組で受信と送信が重なることもある。フォルダー一覧は送受信件数に含めない。
      async function transfer<T>(direction: 'sending' | 'receiving', operation: () => Promise<T>) {
        status[direction]++;
        progress?.({ ...status });
        try {
          return await operation();
        } finally {
          status[direction]--;
          progress?.({ ...status });
        }
      }

      async function reconcile(page: Bookmark) {
        alive();
        const { id } = page;
        const name = id + '.json',
          path = folder + name;
        const before = versions.get(id);
        let local: Version | undefined = before;
        let etag = entries[name]?.ETag;
        if (etag && before?.confirmed?.account === account && before.confirmed.etag === etag) return;

        // 保存先が編集前と同じ版なら、古い本文をダウンロードし直す必要はない。
        const sameBase = etag && before?.base?.account === account && before.base.etag === etag;
        let incoming: Awaited<ReturnType<typeof decodeRecord>> | undefined;
        if (Object.hasOwn(entries, name) && !sameBase) {
          const response = await transfer('receiving', () => remote.get(path));
          alive();
          // 一覧の取得後にファイルが消えた。古い一覧のまま書き戻さない。
          if (response.statusCode === 404) {
            retry = true;
            return;
          }
          if (response.statusCode !== 200)
            throw new UserError(
              uiText('記事本文をダウンロードできませんでした。', 'Article download failed.'),
            );

          etag = response.revision || etag;
          if (!etag)
            throw new UserError(
              uiText('同期先の記事の版を確認できませんでした。', 'Couldn’t verify the article revision.'),
            );
          incoming = await decodeRecord(id, response.body);
        }

        // 完全削除したカードに、他端末に残っていた古い本文を戻さない。
        if (page.deletedAt && !sameBase) {
          if (!incoming) return;
          if (incoming.version.digest !== null) {
            const stamp = Math.max(
              Date.parse(page.deletedAt),
              Date.parse(incoming.version.updatedAt) + 1,
              local ? Date.parse(local.updatedAt) : 0,
            );
            local = { id, updatedAt: new Date(stamp).toISOString(), digest: null };
          }
        }

        let winner: Version;
        let replacement: PreparedArticle | null | undefined;
        if (incoming && (!local || compare(incoming.version, local) >= 0)) {
          winner = incoming.version;
          if (winner.digest !== local?.digest) replacement = incoming.item;
        } else if (local) {
          winner = local;
          const { updatedAt, digest } = local;
          const data: Record<string, unknown> = { format: 1, id, updatedAt, digest };

          // 同期を始めてから本文を編集した場合は、新しい内容で再試行する。
          if (digest !== null) {
            const content = await readArticleForSync(id);
            if (
              !content ||
              (await articleDigest(await unpack(content.body), content.index.truncated)) !== digest
            ) {
              retry = true;
              return;
            }
            data.truncated = content.index.truncated;
            data.gzip = await encodeBody(content.body);
          }

          // 新規作成は同名ファイルがない場合だけ、更新は取得時の版と同じ場合だけ許可する。
          alive();
          const result = await transfer('sending', () =>
            remote.put(
              path,
              JSON.stringify(data),
              'application/json',
              incoming || sameBase ? { ifMatch: etag } : { ifNoneMatch: '*' },
            ),
          );

          // 412 は、確認後に別の端末が書き込んだことを示す。
          if (result.statusCode === 412) {
            retry = true;
            return;
          }
          if (![200, 201, 204].includes(result.statusCode))
            throw new UserError(uiText('記事本文をアップロードできませんでした。', 'Article upload failed.'));
          etag = result.revision;
        } else return;

        // 端末側も、通信前の版が残っている場合だけ結果を反映する。
        alive();
        const confirmed = etag ? { account, etag } : undefined;
        if (
          !(await commitArticleSync(
            before,
            { id, digest: winner.digest, updatedAt: winner.updatedAt, confirmed },
            replacement,
          ))
        )
          retry = true;
        else if (replacement !== undefined) changed = true;
      }

      // 一度に展開する本文を6件までに抑え、メモリを使いすぎないようにする。
      const work = pages.filter((page) => versions.has(page.id) || Object.hasOwn(entries, page.id + '.json'));
      status.total = work.length;
      progress?.({ ...status });
      for (let i = 0; i < work.length; i += 6) {
        const results = await Promise.allSettled(
          work.slice(i, i + 6).map(async (page) => {
            await reconcile(page);
            // 再確認が必要になった回を全件完了とは表示しない。
            if (!retry) {
              status.done++;
              progress?.({ ...status });
            }
          }),
        );
        const failure = results.find((result) => result.status === 'rejected');
        if (failure) throw failure.reason;
      }

      if (!retry) return;
    }

    throw new UserError(
      uiText(
        '記事本文の変更が競合しました。もう一度同期してください。',
        'Conflicting article changes. Try syncing again.',
      ),
    );
  } finally {
    // 一部の記事で同期が止まっても、反映済みの変更を一覧に知らせる。
    if (changed) notifyArticleChanges();
  }
}
