import { UserError } from './user-error';
import { uiText } from './i18n';
import { ARTICLE_LIMIT } from './article';
import { articleDigest, prepareArticle, unpack } from './article-search';
import { bookmarkId } from './bookmark';
import {
  artworkGranted,
  artworkSharingId,
  phixivImagePath,
  validPhixivImagePath,
  type ArtworkScope,
} from './phixiv';
import { importPins, listCardPins, listTagPins } from './pins';
import {
  importAppearances,
  checkedAppearances,
  portableAppearances,
  type AppearanceState,
} from './library-preferences';
import {
  readBackupBatch,
  restoreBatch,
  supportsArticle,
  type BackupProjection,
  type RestoreEntry,
  notifyArticleChanges,
} from './repository';
import { normalizePost } from './validation';
import type { Favorite } from './types';
import {
  createShortcutStore,
  mergeShortcuts,
  portableShortcuts,
  type LibraryShortcuts,
} from './library-shortcuts';

type Stats = { count: number; articles: number };
type Counts = { searches: number; pinned: number; cards?: number };
export interface BackupExtras {
  includeShortcuts?: boolean;
  // 旧版の拡張への引き継ぎだけは、その版が受け取れる設定に限定する。
  legacyHandoff?: boolean;
  record?: (id: string, updatedAt: string, articleDigest?: string | null) => void;
}
type Progress = (count: number) => void;
type Write = (chunk: Blob) => Promise<void>;

// 取り込みの途中で止まった場合、呼び出し元が再試行の方法に合わせて案内できるようにする。
export class InterruptedRestore extends UserError {
  readonly imported: number;
  readonly restored: number;

  constructor(imported: number, restored: number) {
    super(
      uiText('復元が途中で止まりました（追加 ', 'Restore interrupted (added: ') +
        imported +
        uiText('件、本文 ', ', articles: ') +
        restored +
        uiText(
          '件）。空き容量などを確認して同じファイルを再度取り込んでください。',
          '). Check available storage and try the same file again.',
        ),
    );
    this.imported = imported;
    this.restored = restored;
  }
}

// ダウンロードとタブ間のコピーは、同じ形式の検査済みブロックを使う。
export async function backupBlob(progress?: Progress, signal?: AbortSignal, options?: BackupExtras) {
  const chunks: Blob[] = [];
  const stats = await writeBackup(
    async (chunk) => {
      signal?.throwIfAborted();
      chunks.push(chunk);
    },
    progress,
    undefined,
    undefined,
    options,
  );
  signal?.throwIfAborted();
  return { file: new Blob(chunks), stats };
}

const MAX_LINE = 8 * 1024 * 1024;
const invalid = () =>
  new UserError(
    uiText('バックアップが破損しているか、対応していない形式です。', 'Damaged or unsupported backup.'),
  );

const validTime = (s: unknown): s is string =>
  typeof s === 'string' &&
  s.length === 24 &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString() === s;

// 前の行までのハッシュを次の行に含めると、ファイル全体をメモリに載せずに順序も確認できる。
// 目的は破損の検出。作成者の証明や暗号化は行わない。
const encoder = new TextEncoder();

async function checksum(bytes: Uint8Array<ArrayBuffer>) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('');
}

function chain(previous: string, line: string) {
  return checksum(encoder.encode(previous + line + '\n'));
}

// JSONL の先頭に形式と書き出し日時、途中にカードを1件ずつ、末尾に件数とハッシュを記録する。
export async function writeBackup(
  write: Write,
  progress?: Progress,
  fingerprint?: (hash: string) => void,
  projection?: (BackupProjection & ArtworkScope) | 'empty',
  options?: BackupExtras,
): Promise<Stats> {
  // MCPの投影時は設定が渡されても検索履歴・ピンを読まず、通常バックアップの保存実績も残さない。
  const includePins = !projection && !options?.legacyHandoff;
  const appearance = includePins ? await portableAppearances() : undefined;
  const cardRanks = new Map(includePins ? (await listCardPins()).map((id, i) => [id, i + 1] as const) : []);
  let saved: LibraryShortcuts | undefined;
  if (!projection && options?.includeShortcuts) saved = await createShortcutStore(false).load();
  else if (includePins) saved = { searches: [], pinned: await listTagPins() };
  const shortcuts =
    saved && (saved.pinned.length || saved.searches.length) ? portableShortcuts(saved) : undefined;
  // 表紙の元URLは共有用カードから除く。明示した場合の1枚目だけ、復元用カードとは別の欄に記録する。
  const sharing = projection && projection !== 'empty' ? projection : undefined;
  const phixivImages = sharing?.phixiv === true && sharing.phixivImages === true;
  const paths = new WeakMap<Favorite, string>();
  const selection =
    sharing && phixivImages
      ? {
          articles: sharing.articles,
          project(post: Favorite) {
            const selected = sharing.project(post);
            if (selected && artworkGranted(post, sharing)) {
              const path = phixivImagePath(post);
              if (path) paths.set(selected, path);
            }
            return selected;
          },
        }
      : sharing;
  const header = JSON.stringify({
    app: 'TrueFav',
    format: 'library',
    version: 1,
    exportedAt: new Date().toISOString(),
    ...(shortcuts && { shortcuts }),
    ...(appearance && { appearance }),
    // 一括許可しか読めない旧版には常にオフと伝える。許可した作品番号は対象行にだけ記録する。
    ...(sharing && {
      mcp: {
        phixiv: false,
        ...(sharing.phixiv === true && { phixivPerWork: true }),
        ...(phixivImages && { phixivImages: true }),
      },
    }),
  });
  if (header.length > MAX_LINE) throw invalid();
  let hash = await chain('', header);
  let contentHash = shortcuts && fingerprint ? await chain('', JSON.stringify(shortcuts)) : '';
  if (appearance && fingerprint) contentHash = await chain(contentHash, JSON.stringify(appearance));
  await write(new Blob([header + '\n']));

  let cursor: string | undefined;
  const stats = { count: 0, articles: 0 };
  do {
    // 共有停止時は、ライブラリを読めない状態でも空のファイルを書けるようにする。
    if (projection === 'empty') break;

    const batch = await readBackupBatch(cursor, selection);
    cursor = batch.after;
    const lines: Uint8Array<ArrayBuffer>[] = [];

    for (const entry of batch.entries) {
      const post = normalizePost(entry.post);
      const artwork = sharing && artworkSharingId(post);
      const permitted = sharing && artworkGranted(post, sharing);
      // URLとIDが食い違うカードは復元時に弾かれる。保存が成功したように見せない。
      if (post.kind === 'bookmark' && (await bookmarkId(post.url)) !== post.id) throw invalid();
      let article;

      // 記事本文、検索用の索引、同期用の版が同じ内容を指すことを確認する。
      if ('version' in entry && supportsArticle(post) && (!artwork || permitted)) {
        const { version, index, body } = entry;
        if (version && (version.id !== post.id || !validTime(version.updatedAt))) throw invalid();

        if (version?.digest) {
          if (index?.id !== post.id || body === undefined) throw invalid();
          const text = await unpack(body);
          if (
            !text ||
            text.length !== index.length ||
            text.length > ARTICLE_LIMIT ||
            (await articleDigest(text, index.truncated)) !== version.digest
          )
            throw invalid();

          article = {
            text,
            truncated: index.truncated,
            updatedAt: version.updatedAt,
            digest: version.digest,
          };
          stats.articles++;
        } else {
          if (body !== undefined || index) throw invalid();
          // 明示的に本文を消した場合は、削除した日時を残す。
          if (version) article = { updatedAt: version.updatedAt, digest: null };
        }
      }

      // 順位はカードとは独立した復元用の情報。ゴミ箱や別の一覧のIDをファイルに残さない。
      const line = JSON.stringify({
        post,
        article,
        pin: cardRanks.get(post.id),
        ...(permitted && { phixivArtwork: artwork, phixivImagePath: paths.get(entry.post) }),
      });
      if (line.length > MAX_LINE) throw invalid();
      // 検査値の計算に使ったUTF-8をそのまま書き出す。大きなJSON文字列を何件も保持しない。
      const encoded = encoder.encode(hash + line + '\n');
      lines.push(encoded.subarray(hash.length));
      hash = await checksum(encoded);
      if (!projection) options?.record?.(post.id, post.updatedAt, article?.digest);
      stats.count++;
    }

    // 自動バックアップの変更判定には、毎回変わる書き出し日時を含めない。
    if (lines.length) {
      const block = new Blob(lines);
      if (fingerprint) {
        // 従来の変更判定と同じように、最後のカードの改行にさらに改行を1つ加える。
        const bytes = await new Blob([contentHash, block, '\n']).arrayBuffer();
        contentHash = await checksum(new Uint8Array(bytes));
      }
      await write(block);
    }
    progress?.(stats.count);
  } while (cursor);

  await write(new Blob([JSON.stringify({ end: true, ...stats, hash }) + '\n']));
  fingerprint?.(contentHash);
  return stats;
}

async function* readLines(file: Blob) {
  const reader = file
    .stream()
    .pipeThrough(new TextDecoderStream('utf-8', { fatal: true }))
    .getReader();
  // 長い行が細かく分割されても、読み終えた部分を何度もつないで検索しない。
  let parts: string[] = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;

      let start = 0;
      for (;;) {
        const end = value.indexOf('\n', start);
        const piece = value.slice(start, end === -1 ? value.length : end);
        length += piece.length;
        if (length > MAX_LINE) throw invalid();

        if (end === -1) {
          if (piece) parts.push(piece);
          break;
        }

        const line = parts.length ? parts.join('') + piece : piece;
        yield line.endsWith('\r') ? line.slice(0, -1) : line;
        parts = [];
        length = 0;
        start = end + 1;
      }
    }

    if (length) yield parts.join('');
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function parse(line: string) {
  try {
    const value = JSON.parse(line);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {
    // JSON の構文エラーと内容の不整合は、同じ破損エラーとして伝える。
  }
  throw invalid();
}

type SharedArtwork = { id: string; path?: string };

interface ScanOptions {
  progress?: Progress;
  commit?: (rows: RestoreEntry[]) => Promise<void>;
  indexBody?: (post: Favorite) => boolean;
  checkpoint?: (count: number, hash: string) => void;
  artworks?: Map<string, SharedArtwork>;
}

// 検査だけなら commit を省略する。復元時は、検査済みの区切りと照合してから保存する。
async function scan(file: Blob, { progress, commit, indexBody, checkpoint, artworks }: ScanOptions = {}) {
  let phixiv: boolean | undefined;
  let phixivImages = false;
  let shortcuts: LibraryShortcuts | undefined;
  let appearance: AppearanceState | undefined;
  const pins = new Map<number, string>();
  let hash = '',
    ended = false,
    lastId = '';
  let batch: RestoreEntry[] = [];
  const stats = { count: 0, articles: 0 };

  for await (const line of readLines(file)) {
    const row = parse(line);
    if (ended) throw invalid();

    if (!hash) {
      if (
        row.app !== 'TrueFav' ||
        row.format !== 'library' ||
        row.version !== 1 ||
        !validTime(row.exportedAt)
      )
        throw invalid();
      if (Object.hasOwn(row, 'mcp')) {
        phixiv = row.mcp?.phixiv === false && row.mcp?.phixivPerWork === true;
        phixivImages = phixiv && row.mcp?.phixivImages === true;
      }
      if (Object.hasOwn(row, 'shortcuts')) {
        if (phixiv !== undefined) throw invalid();
        try {
          shortcuts = portableShortcuts(row.shortcuts);
        } catch {
          throw invalid();
        }
      }
      if (Object.hasOwn(row, 'appearance')) {
        if (phixiv !== undefined) throw invalid();
        try {
          appearance = await checkedAppearances(row.appearance);
        } catch {
          throw invalid();
        }
      }
      hash = await chain('', line);
      continue;
    }

    // 末尾の件数とハッシュが一致し、その後に余分な行がなければ正常。
    if (row.end === true) {
      if (row.count !== stats.count || row.articles !== stats.articles || row.hash !== hash) throw invalid();
      ended = true;
      continue;
    }

    // 出力時と同じ ID の昇順を要求し、重複したカードもここで検出する。
    let post: Favorite;
    try {
      post = normalizePost(row.post);
    } catch {
      // 取り込み元の記録を、利用者が入力中のカードと取り違えないようにする。
      throw invalid();
    }
    if (post.deletedAt || post.trashedAt || post.id <= lastId) throw invalid();
    // MCP以外の復元や、許可がない旧形式にはこの欄を読み込まない。
    if (artworks && phixiv && post.kind === 'bookmark') {
      const id = artworkSharingId(post);
      if (id && row.phixivArtwork === id) {
        const work: SharedArtwork = { id };
        if (
          phixivImages &&
          !post.pixiv?.coverCleared &&
          !post.attachments &&
          validPhixivImagePath(post.url, row.phixivImagePath)
        )
          work.path = row.phixivImagePath;
        artworks.set(post.id, work);
      }
    }
    if (Object.hasOwn(row, 'pin')) {
      if (phixiv !== undefined || !Number.isSafeInteger(row.pin) || row.pin < 1 || pins.has(row.pin))
        throw invalid();
      pins.set(row.pin, post.id);
    }
    // URLとIDの照合は行の検査値から独立している。前の行との連鎖を保ち、両方の完了を待つ。
    const [nextHash, expectedId] = await Promise.all([
      chain(hash, line),
      post.kind === 'bookmark' ? bookmarkId(post.url) : post.id,
    ]);
    if (expectedId !== post.id) throw invalid();
    hash = nextHash;
    lastId = post.id;

    const entry: RestoreEntry = { post };
    if (row.article !== undefined) {
      if (!supportsArticle(post) || !validTime(row.article?.updatedAt)) throw invalid();
      const { updatedAt, text, digest, truncated } = row.article;
      if (digest === null && text === undefined && truncated === undefined) {
        entry.article = { updatedAt, item: null };
      } else {
        if (
          typeof text !== 'string' ||
          !text ||
          text.length > ARTICLE_LIMIT ||
          typeof truncated !== 'boolean' ||
          typeof digest !== 'string'
        )
          throw invalid();

        // 検証だけのときや、MCP の共有対象外の本文には索引を作らない。
        if (commit && (!indexBody || indexBody(post))) {
          const item = await prepareArticle(post.id, { text, truncated });
          if (item.digest !== digest || item.index.length !== text.length) throw invalid();
          entry.article = { updatedAt, item };
        } else if (digest !== (await articleDigest(text, truncated))) throw invalid();
        stats.articles++;
      }
    }

    stats.count++;

    if (commit) batch.push(entry);
    if (stats.count % 32 === 0) {
      checkpoint?.(stats.count, hash);
      if (commit) {
        await commit(batch);
        batch = [];
      }
      progress?.(stats.count);
    }
  }

  if (!ended) throw invalid();
  if (stats.count % 32 !== 0 || !stats.count) checkpoint?.(stats.count, hash);
  if (commit && batch.length) await commit(batch);
  return { stats, checksum: hash, phixiv, shortcuts, pins, appearance };
}

export async function verifyBackup(file: Blob) {
  const { stats, checksum } = await scan(file);
  return { ...stats, checksum };
}

// MCP には最後まで検証できたデータだけを渡す。
// 途中で失敗した場合は、読み込み済みのカードも返さない。
export async function readBackupSnapshot(
  file: Blob,
  select: (post: Favorite) => boolean,
  includeBodies: boolean,
  onMcpSettings?: (settings: {
    phixiv: boolean | undefined;
    artworks: ReadonlyMap<string, SharedArtwork>;
  }) => void,
) {
  const rows: RestoreEntry[] = [];
  const artworks = new Map<string, SharedArtwork>();
  const { phixiv } = await scan(file, {
    artworks: onMcpSettings && artworks,
    commit: async (batch) => {
      for (const entry of batch) {
        if (select(entry.post)) rows.push(entry);
        else artworks.delete(entry.post.id);
      }
    },
    indexBody: (post) => includeBodies && select(post),
  });
  onMcpSettings?.({ phixiv, artworks });
  return rows;
}

// 末尾が壊れたファイルから先頭の数件だけ復元してしまうのを防ぐため、
// 最初の読み込みではファイル全体を検査し、書き込みはしない。
export async function restoreBackup(
  file: Blob,
  approve: (stats: Stats & { shortcuts?: Counts }) => boolean | Promise<boolean> = () => true,
  progress?: (phase: 'check' | 'restore', count: number) => void,
) {
  // 各32件の末尾と最終行の照合値だけを記憶する。本文や画像は検査後に保持しない。
  const checkpoints = new Map<number, string>();
  const checked = await scan(file, {
    progress: (n) => progress?.('check', n),
    checkpoint: (count, hash) => checkpoints.set(count, hash),
  });
  const info = checked.shortcuts;
  const pinnedCards = checked.pins.size;
  if (
    !(await approve({
      ...checked.stats,
      ...((info || pinnedCards > 0) && {
        shortcuts: {
          searches: info?.searches.length ?? 0,
          pinned: info?.pinned.length ?? 0,
          ...(pinnedCards > 0 && { cards: pinnedCards }),
        },
      }),
    }))
  )
    return;

  // 確認が済んだ同じファイルをもう一度読み、ここから端末に書き込む。
  const result: {
    imported: number;
    restored: number;
    skipped: number;
    shortcuts?: Counts;
  } = {
    imported: 0,
    restored: 0,
    skipped: 0,
  };
  // 処理中にタブが閉じられると finally に到達しない。別タブで保存済みの分を読み直す。
  // 通常の取り込みは全件が終わったときに一度だけ通知する。
  const onHide = () => {
    if (result.imported || result.restored) notifyArticleChanges();
  };
  if (typeof window !== 'undefined') window.addEventListener('pagehide', onHide);
  try {
    const restored = await scan(file, {
      progress: (n) => progress?.('restore', n),
      checkpoint: (count, hash) => {
        if (checkpoints.get(count) !== hash) throw invalid();
      },
      commit: async (entries) => {
        const changes = await restoreBatch(entries);
        result.imported += changes.imported;
        result.restored += changes.restored;
        result.skipped += changes.skipped;
      },
    });
    if (restored.checksum !== checked.checksum) throw invalid();
    // データ全体の検査と取り込みの両方が終わった後にだけ一覧の設定を追加する。
    if (info) result.shortcuts = await mergeShortcuts(info);
    if (checked.appearance) await importAppearances(checked.appearance);
    if (pinnedCards) {
      const ids = [...checked.pins].sort(([a], [b]) => a - b).map(([, id]) => id);
      const { cards } = await importPins(ids, []);
      result.shortcuts ??= { searches: 0, pinned: 0 };
      result.shortcuts.cards = cards;
    }
    return result;
  } catch (error) {
    if (!result.imported && !result.restored) throw error;

    // すでに確定した分は残るため、再試行に必要な件数を知らせる。
    throw new InterruptedRestore(result.imported, result.restored);
  } finally {
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', onHide);
    if (result.imported || result.restored) notifyArticleChanges();
  }
}
