import { articleDigest, unpack, type ArticleBody, type ArticleIndex } from './article-search';
import { isRegisteredProvider } from '../integrations/cloud';
import { checkHandoffCache, clearHandoffCache } from './handoff-cache';
import { commitWrites, request } from './indexed-db';
import { savedLinkPrefix } from './saved-link-index';
import { memoRevisionPrefix } from './memo-revisions';
import { readingCopyPrefix } from './reading-copy';
import { draftSummaries } from './memo-drafts';
import { recentCardsKey } from './recent-cards';
import { readingPrefix } from './reading-position';
import {
  CARD_VERSIONS_KEY,
  handoffTransaction,
  LAST_SYNC_KEY,
  supportsArticle,
  type ArticleVersion,
} from './repository';
import { CREDENTIALS_KEY, LOCK_NAME, articleAccount } from './sync';
import { SYNC_SUMMARY_KEY } from './sync-changes';
import { fileReceiptKey, downloadAttemptKey } from './backup-record';
import { LAST_HANDOFF_CLEANUP_KEY, type Credentials } from './web-auth';
import { preferredLibraryKey } from './launcher-protocol';
import { isNoteUrl } from './note';
import type { Favorite } from './types';

const libraryLock = 'truefav:open-web-library';
const articleKeys = ['article-body:', 'article-index:', 'article-version:'];
const range = (prefix: string) => IDBKeyRange.bound(prefix, prefix + '\uffff');
const encoder = new TextEncoder();

// 起動中や同期の担当待ちのタブも含める。起動先を拡張版にした案内タブとデモは対象外。
export async function holdWebLibrary() {
  if (!navigator.locks) return;
  await new Promise<void>((ready, fail) => {
    void navigator.locks
      .request(
        libraryLock,
        { mode: 'shared' },
        () =>
          new Promise<void>((release) => {
            window.addEventListener('pagehide', () => release(), { once: true });
            window.addEventListener('pageshow', (event) => {
              if (event.persisted) location.reload();
            });
            ready();
          }),
      )
      .catch(fail);
  });
}

export type CleanupProof = {
  cards: string[];
  articles: number;
  bytes: number;
  connected: boolean;
  account?: string;
  deletedCount: number;
};

type Issue =
  | 'open'
  | 'trash'
  | 'original'
  | 'pending'
  | 'draft'
  | 'offline'
  | 'sharing'
  | 'empty'
  | 'changed'
  | 'mismatch'
  | 'syncChanged';
export class CleanupBlocked extends Error {
  constructor(readonly issue: Issue) {
    super(issue);
  }
}

// 非同期の本文検査・照合中にも、同じIDBスナップショットを維持する。
// 操作を待つ間は使わない。保留するのはキー1件の読み取りだけで、失敗時は全体を中止。
async function during<T>(meta: IDBObjectStore, work: Promise<T>, signal: AbortSignal): Promise<T> {
  let done = false;
  const result = work.finally(() => {
    done = true;
  });
  void result.catch(() => {});
  // 相手の応答と同時に中断された場合、取り消し済みのトランザクションに読み取りを追加しない。
  signal.throwIfAborted();
  do {
    await request(meta.getKey(LAST_SYNC_KEY));
    signal.throwIfAborted();
  } while (!done);
  return result;
}

// オブジェクトのプロパティ順は復元前後で変わり得る。配列の順、タグ、画像、手動編集も照合する。
function ordered(_key: string, value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  if (Object.getPrototypeOf(value) !== Object.prototype) throw new CleanupBlocked('mismatch');
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

async function fingerprint(
  post: Favorite,
  body: ArticleBody | undefined,
  index: ArticleIndex | undefined,
  version: ArticleVersion | undefined,
  account: string | undefined,
  salt: string,
) {
  if (version) {
    if (!supportsArticle(post) || version.id !== post.id) throw new CleanupBlocked('mismatch');
    if (account && (version.confirmed?.account !== account || !version.confirmed.etag))
      throw new CleanupBlocked('pending');
  }
  let bytes = 0;
  if (version?.digest) {
    if (!index || index.id !== post.id || body === undefined) throw new CleanupBlocked('mismatch');
    const text = await unpack(body);
    if (text.length !== index.length || (await articleDigest(text, index.truncated)) !== version.digest)
      throw new CleanupBlocked('mismatch');
    bytes = typeof body === 'string' ? encoder.encode(body).length : body.byteLength;
  } else if (body !== undefined || index !== undefined) throw new CleanupBlocked('mismatch');
  const record = JSON.stringify(post, ordered);
  const article = version ? [version.updatedAt, version.digest] : null;
  return {
    hash: await articleDigest(JSON.stringify([salt, record, article]), false),
    bytes: bytes + encoder.encode(record).length,
    article: !!version?.digest,
  };
}

async function inspect(tx: IDBTransaction, source: boolean, salt: string, signal: AbortSignal) {
  const meta = tx.objectStore('meta');
  const posts = tx.objectStore('posts');
  const pending = tx.objectStore('pending');
  const credentials = await request<Credentials | undefined>(meta.get(CREDENTIALS_KEY));
  const connected = credentials != null;
  if (source) {
    if (await request(meta.count(range('local-file:')))) throw new CleanupBlocked('original');
    // この照合では書き込まず、有効な下書きがあるときだけ引き継ぎ後の削除を止める。
    if ((await draftSummaries(meta)).length) throw new CleanupBlocked('draft');
    // 控えは転送やバックアップの対象外。引き継ぎ後の削除に巻き込まない。
    if (await request(meta.count(range(readingCopyPrefix)))) throw new CleanupBlocked('offline');
    for (const key of ['truefav-mcp-remote', 'truefav-mcp-export']) {
      if ((await request(meta.get(key))) != null) throw new CleanupBlocked('sharing');
    }
    // 未接続時は全カードが pending にも入る。接続中だけ未送信の印とみなす。
    if (
      connected &&
      (!isRegisteredProvider(credentials.provider) ||
        !credentials.address ||
        (await request(pending.count())) ||
        !(await request(meta.get(LAST_SYNC_KEY))))
    )
      throw new CleanupBlocked('pending');
  }
  const account = credentials ? await during(meta, articleAccount(credentials), signal) : undefined;
  // 拡張版では接続済みでも同期が終わっていない場合に退避を勧める。サービス名や認証情報は渡さない。
  let syncReady =
    !source &&
    !!credentials &&
    isRegisteredProvider(credentials.provider) &&
    !!credentials.address &&
    !!(await request(meta.get(LAST_SYNC_KEY))) &&
    !(await request(pending.count()));
  const result: CleanupProof = { cards: [], articles: 0, bytes: 0, connected, account, deletedCount: 0 };
  const ids = new Set<string>();
  const labels: string[] = [];
  const deleted = new Set<string>();
  let after: IDBKeyRange | undefined;
  const limit = 16;
  for (;;) {
    signal.throwIfAborted();
    const rows: Favorite[] = await request(posts.getAll(after, limit));
    if (!rows.length) break;
    const live = rows.filter((post) => {
      if (source && post.trashedAt && !post.deletedAt) throw new CleanupBlocked('trash');
      if (source && post.deletedAt) deleted.add(post.id);
      return !post.deletedAt && !post.trashedAt;
    });
    const items = await during(
      meta,
      Promise.all(
        live.map(async (post) => {
          ids.add(post.id);
          // 表示用の短い見出しはWeb版内だけに保持。照合値や送信するオブジェクトに含めない。
          if (source) {
            const title = post.kind === 'bookmark' ? post.title : '';
            // タイトルが既定値の「メモ」だけでも見分けられるように、単独メモは本文の冒頭も添える。
            const line =
              isNoteUrl(post.url) && post.memo
                ? title + '  ' + post.memo
                : title || post.text || post.memo || post.url;
            labels.push(line.slice(0, 96).replace(/\s+/g, ' ') + (line.length > 96 ? '…' : ''));
          }
          const [body, index, version] = await Promise.all(
            articleKeys.map((prefix) => request(meta.get(prefix + post.id))),
          );
          if (syncReady && version && (version.confirmed?.account !== account || !version.confirmed?.etag))
            syncReady = false;
          return fingerprint(post, body, index, version, source ? account : undefined, salt);
        }),
      ),
      signal,
    );
    for (const item of items) {
      result.cards.push(item.hash);
      result.bytes += item.bytes;
      if (item.article) result.articles++;
    }
    if (rows.length < limit) break;
    after = IDBKeyRange.lowerBound(rows[rows.length - 1].id, true);
  }
  if (source) {
    if (!ids.size) throw new CleanupBlocked('empty');
    // 孤立した記事や未送信の削除記録を巻き込まない。
    for (const prefix of articleKeys) {
      const keys = await request(meta.getAllKeys(range(prefix)));
      for (const key of keys) {
        const id = String(key).slice(prefix.length);
        if (ids.has(id)) continue;
        if (prefix !== 'article-version:' || !deleted.has(id)) throw new CleanupBlocked('mismatch');
        const marker = await request<ArticleVersion>(meta.get(key));
        if (marker?.digest !== null || marker.id !== id) throw new CleanupBlocked('mismatch');
        if (account && marker.confirmed?.account !== account) throw new CleanupBlocked('pending');
      }
    }
    const pendingKeys = await request(pending.getAllKeys());
    if (pendingKeys.some((k) => !ids.has(String(k)) && !deleted.has(String(k))))
      throw new CleanupBlocked('pending');
  }
  result.deletedCount = deleted.size;
  return { proof: result, ids, labels, syncReady };
}

// 詳細の照合は不一致が確定したときだけ。双方が対応している場合も、削除の可否は
// fingerprint の完全一致だけで判断する。並びは fields: 1 の通信仕様。
const fields = ['memo', 'tags', 'images', 'text', 'article', 'time', 'other'] as const;
export type Difference = (typeof fields)[number] | 'missing';
export function isDifferenceList(value: unknown): value is Difference[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= fields.length &&
    new Set(value).size === value.length &&
    Array.from(value).every((key) => (key === 'missing' ? value.length === 1 : fields.includes(key)))
  );
}
type Explain = { positions: number[]; exchange: (hashes: string[][]) => Promise<void> };
type DetailPeer = { receive: () => Promise<unknown>; send: (changes: Difference[][]) => void };
const batchSize = 16;
const cardKey = (salt: string, id: string) => articleDigest(JSON.stringify([salt, 'card-id', id]), false);

async function fieldProof(tx: IDBTransaction, id: string, salt: string) {
  const [post, version] = await Promise.all([
    request<Favorite>(tx.objectStore('posts').get(id)),
    request<ArticleVersion | undefined>(tx.objectStore('meta').get('article-version:' + id)),
  ]);
  // 画像は再読込するが、記事は同じトランザクション内で本文と照合済みの値だけを使う。
  const { memo, tags, attachments, savedAt, updatedAt, text, textEdited, ...rest } = post;
  const { title, pageImage, media, ...other } = rest as typeof rest & {
    title?: string;
    pageImage?: string;
    media?: unknown;
  };
  const groups = {
    memo: { memo },
    tags: { tags },
    images: { attachments, pageImage, media },
    text: { title, text, textEdited },
    article: version?.digest ?? null,
    time: { savedAt, updatedAt, articleUpdatedAt: version?.updatedAt },
    other,
  };
  return Promise.all([
    cardKey(salt, id),
    ...fields.map((key) => articleDigest(JSON.stringify([salt, id, key, groups[key]], ordered), false)),
  ]);
}

async function compareDetails(
  tx: IDBTransaction,
  salt: string,
  candidates: string[],
  count: number,
  peer: DetailPeer,
  signal: AbortSignal,
) {
  const meta = tx.objectStore('meta');
  const lookup = new Map<string, string>();
  for (let i = 0; i < candidates.length; i += 64) {
    const ids = candidates.slice(i, i + 64);
    const keys = await during(meta, Promise.all(ids.map((id) => cardKey(salt, id))), signal);
    keys.forEach((key, j) => lookup.set(key, ids[j]));
  }
  for (let offset = 0; offset < count; offset += batchSize) {
    const rows = await during(meta, peer.receive(), signal);
    if (!Array.isArray(rows) || rows.length !== Math.min(batchSize, count - offset))
      throw new CleanupBlocked('mismatch');
    const checks = Array.from(rows, async (row): Promise<Difference[]> => {
      if (
        !Array.isArray(row) ||
        row.length !== fields.length + 1 ||
        !Array.from(row).every((hash) => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash))
      )
        throw new CleanupBlocked('mismatch');
      const id = lookup.get(row[0]);
      if (!id) return ['missing'];
      const mine = await fieldProof(tx, id, salt);
      const changes = fields.filter((_, j) => row[j + 1] !== mine[j + 1]);
      return changes.length ? changes : ['other'];
    });
    peer.send(await during(meta, Promise.all(checks), signal));
  }
}

export async function verifyExtensionCopy(
  salt: string,
  cards: string[],
  report: (matches: boolean, missing: number[], syncReady: boolean) => Promise<void | DetailPeer>,
  signal: AbortSignal,
) {
  const tx = await handoffTransaction('readonly');
  const meta = tx.objectStore('meta');
  await commitWrites(tx, async () => {
    const { proof, syncReady, ids } = await inspect(tx, false, salt, signal);
    const hashes = new Set(proof.cards);
    const missing: number[] = [];
    cards.forEach((hash, i) => {
      if (!hashes.has(hash)) missing.push(i);
    });
    const webHashes = new Set(cards);
    const matches = cards.length > 0 && webHashes.size === cards.length && !missing.length;
    // 確定時はWeb版の完了通知まで拡張版への書き込みを待たせる。
    const peer = await during(meta, report(matches, missing, syncReady), signal);
    if (peer && missing.length) {
      const candidates = [...ids].filter((_, i) => !webHashes.has(proof.cards[i]));
      await compareDetails(tx, salt, candidates, missing.length, peer, signal);
    }
  });
}

export async function reviewWebCopy(
  salt: string,
  expected: CleanupProof | undefined,
  match: (cards: string[], labels: string[]) => Promise<boolean | Explain>,
  signal: AbortSignal,
) {
  if (!navigator.locks) throw new CleanupBlocked('open');
  const locks = [libraryLock, LOCK_NAME, 'truefav-mcp-export', 'truefav-mcp-remote', 'truefav-recovery'];
  const run = async (index: number): Promise<CleanupProof> => {
    const name = locks[index];
    if (name) {
      return navigator.locks.request(name, { ifAvailable: true }, (lock) => {
        if (!lock) throw new CleanupBlocked('open');
        return run(index + 1);
      });
    }
    await checkHandoffCache();
    signal.throwIfAborted();
    const previous = localStorage.getItem(preferredLibraryKey);
    const tx = await handoffTransaction(expected ? 'readwrite' : 'readonly');
    const meta = tx.objectStore('meta');
    let proof: CleanupProof;
    let switched = false;
    const abort = () => {
      try {
        tx.abort();
      } catch {
        // 既に終了したトランザクションでは完了結果を使う。
      }
    };
    signal.addEventListener('abort', abort, { once: true });
    try {
      await commitWrites(tx, async () => {
        const inspection = await inspect(tx, true, salt, signal);
        proof = inspection.proof;
        if (
          expected &&
          (proof.account !== expected.account ||
            proof.connected !== expected.connected ||
            proof.deletedCount !== expected.deletedCount ||
            proof.cards.length !== expected.cards.length ||
            proof.cards.some((hash, i) => hash !== expected.cards[i]))
        )
          throw new CleanupBlocked('changed');
        const result = await during(meta, match(proof.cards, inspection.labels), signal);
        if (result !== true) {
          if (result) {
            const ids = [...inspection.ids];
            for (let i = 0; i < result.positions.length; i += batchSize) {
              const rows = result.positions.slice(i, i + batchSize);
              const work = Promise.all(rows.map((pos) => fieldProof(tx, ids[pos], salt)));
              const hashes = await during(meta, work, signal);
              await during(meta, result.exchange(hashes), signal);
            }
          }
          throw new CleanupBlocked('mismatch');
        }
        if (!expected) return;
        await during(meta, clearHandoffCache(), signal);
        signal.throwIfAborted();
        localStorage.setItem(preferredLibraryKey, 'extension');
        switched = true;
        // 接続情報とカードを同じトランザクションで取り除く。通常の削除・同期通知は発行しない。
        meta.delete(CREDENTIALS_KEY);
        meta.delete(LAST_SYNC_KEY);
        meta.delete(SYNC_SUMMARY_KEY);
        meta.delete(CARD_VERSIONS_KEY);
        meta.delete(fileReceiptKey);
        meta.delete(downloadAttemptKey);
        meta.put(Date.now(), LAST_HANDOFF_CLEANUP_KEY);
        meta.delete('truefav-mcp-history');
        meta.delete(recentCardsKey);
        // ピンは照合対象外。コピー後の並べ替えや未転送の解除を失わないよう、
        // カードID・順序などの記録はタグのピンと同じく残す。本文は残さない。
        for (const prefix of [
          savedLinkPrefix,
          memoRevisionPrefix,
          readingPrefix,
          'memo-draft:',
          'memo-draft-images:',
          'article-body:',
          'article-index:',
          'file-cache:',
          'file-cache-digest:',
          'local-file-digest:',
        ])
          meta.delete(range(prefix));
        meta.delete('local-file-digests-ready');
        const pending = tx.objectStore('pending');
        const posts = tx.objectStore('posts');
        if (proof.deletedCount) {
          // 完全削除の記録は照合の対象外。今ある記録を消したり、新たに作ったりしない。
          for (const id of inspection.ids) {
            pending.delete(id);
            posts.delete(id);
            meta.delete('article-version:' + id);
          }
        } else {
          meta.delete(range('article-version:'));
          pending.clear();
          posts.clear();
        }
      });
    } catch (error) {
      if (switched) {
        if (previous == null) localStorage.removeItem(preferredLibraryKey);
        else localStorage.setItem(preferredLibraryKey, previous);
      }
      throw error;
    } finally {
      signal.removeEventListener('abort', abort);
    }
    return proof!;
  };
  return run(0);
}
