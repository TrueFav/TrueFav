import { artworkSharingId, changeArtworkGrants, phixivAvailable, validArtworkId } from './phixiv';
import { UserError } from './user-error';
import { verifyBackup, writeBackup } from './backup';
import { uiText } from './i18n';
import { matchesMcpTag, sharedCard } from './mcp-scope';
import { getMeta, readBackupBatch, setMeta } from './repository';
import { mainDatabase } from './profile-context';
import { request } from './indexed-db';
import type { Favorite } from './types';
import { normalizeTags } from './validation';
import type { WriteOp } from './mcp-request';

export type McpScope = {
  tag: string;
  articles: boolean;
  memos: boolean;
  images: boolean;
  files?: boolean;
  phixiv?: true;
  phixivImages?: true;
};
export type McpState = McpScope & {
  artworkGrants?: string[];
  revision?: string;
  name: string;
  count: number;
  updatedAt: number;
  problem?: boolean;
  unverified?: boolean;
  paused?: boolean;
};

type ExportSettings = McpScope & Pick<McpState, 'artworkGrants'>;

type Target = FileSystemFileHandle & {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
};

// content は共有内容に変更があるか、digest は保存したファイルが書き換わっていないかの判定に使う。
export type Inbox = {
  key: string;
  handle: FileSystemFileHandle;
  allowed: WriteOp[];
  automatic: boolean;
  done: string[];
};

export type ExportRecord = {
  handle: Target;
  inbox?: Inbox;
  state: McpState;
  content: string;
  digest: string;
  modified: number;
};

// 出力先と設定は端末内の meta に保存し、カードの同期やバックアップには含めない。
// setMeta は画面の再読み込みを呼び出さないため、更新の連鎖も起きない。
const key = 'truefav-mcp-export';

// 初回と再読み込みで同じ判定を使う。欠けた設定や文字列の "false" は許可に含めない。
function sharingOptions(scope: McpScope) {
  return {
    articles: scope.articles === true,
    memos: scope.memos === true,
    images: scope.images === true,
    files: scope.files === true,
    ...(scope.phixiv === true && { phixiv: true as const }),
    ...(scope.phixiv === true && scope.phixivImages === true && { phixivImages: true as const }),
  };
}

async function current() {
  const entry = await getMeta<ExportRecord>(key);
  if (!entry) return;

  // 画面に表示する許可と、共有ファイルに書き出す項目をそろえる。
  Object.assign(entry.state, sharingOptions(entry.state));
  if (entry.state.phixiv !== true) delete entry.state.phixiv;
  if (!entry.state.phixiv || entry.state.phixivImages !== true) delete entry.state.phixivImages;
  const grants = entry.state.artworkGrants;
  if (!entry.state.phixiv || !Array.isArray(grants) || !grants.every(validArtworkId))
    delete entry.state.artworkGrants;

  // 旧版でも初回書き込みの途中で画面を閉じると、照合用の値が空のまま残る。
  if (!entry.digest) entry.state.unverified = true;
  // 共有先の識別子がない旧設定は、最初の表示時に識別子だけを補い、許可は引き継がない。
  if (entry.state.phixiv && !entry.state.revision && !entry.state.unverified) {
    entry.state.revision = crypto.randomUUID();
    delete entry.state.artworkGrants;
    await setMeta(key, entry);
  }
  return entry;
}

export function mcpState() {
  // 別のタブが初回の書き出し中なら、仮記録を失敗として表示せずに完了を待つ。
  return exclusive(async () => (await current())?.state);
}

// 他のタブが更新中のファイルを同時に書き換えたり、共有を停止したりしないようにする。
let queue = Promise.resolve();

async function exclusive<T>(work: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) return await navigator.locks.request(key, work);

  // Web Locks が使えない場合は、この画面内で順番に実行する。
  const result = queue.then(work);
  queue = result.then(
    () => {},
    () => {},
  );
  return result;
}

// 手動バックアップには共有対象外のメモや画像も入る。MCPの開始と同じロックを使い、
// 照合から書き込みの確定までの間に、別のタブがこのファイルを共有先に選ぶのを防ぐ。
export function writeOutsideMcpFile<T>(
  file: FileSystemFileHandle,
  write: (stream: FileSystemWritableFileStream) => Promise<T>,
) {
  return exclusive(async () => {
    // 追加プロファイルの書き出しでも、共有ファイルと受信箱の指定はメインで照合する。
    const meta = (await mainDatabase()).transaction('meta').objectStore('meta');
    const entry = await request<ExportRecord | undefined>(meta.get(key));
    if (entry) {
      // 休止中や初回出力を確認できない場合にも、接続先のAIが読める可能性がある。
      let separate = false;
      try {
        separate =
          (await file.isSameEntry(entry.handle)) === false &&
          (!entry.inbox || (await file.isSameEntry(entry.inbox.handle)) === false);
      } catch {
        // 照合できた場合だけ書き込む。名前の一致だけでは同じファイルか分からない。
      }
      if (!separate)
        throw new UserError(
          uiText(
            'MCP用ファイルへの上書きを防ぐため、バックアップを中止しました。別のファイルを選んでください。',
            'Backup canceled to avoid overwriting the MCP file. Choose a different file.',
          ),
        );
    }

    const stream = await file.createWritable();
    try {
      const result = await write(stream);
      await stream.close();
      return result;
    } catch (error) {
      await stream.abort().catch(() => {});
      throw error;
    }
  });
}

// 共有の指定にはマイタグだけを使う。保存元サイトの自動タグでは共有しない。
export function projectMcpCard(post: Favorite, scope: ExportSettings): Favorite | undefined {
  if (!matchesMcpTag(post, scope.tag, scope.files, scope.memos)) return;
  return sharedCard(post, scope);
}

// 共有停止時は scope を省略し、カードが0件の有効な JSONL を作る。
async function snapshot(scope?: ExportSettings) {
  const parts: Blob[] = [];
  let content = '';

  const { count } = await writeBackup(
    async (chunk) => {
      parts.push(chunk);
    },
    undefined,
    (hash) => {
      // カードが同じでも、共有ヘッダーの許可が変わったら書き直す。
      content =
        scope?.phixivImages === true
          ? `phixiv-work-images:${hash}`
          : scope?.phixiv === true
            ? `phixiv-work:${hash}`
            : hash;
    },
    scope
      ? {
          articles: scope.articles,
          phixiv: scope.phixiv === true,
          phixivImages: scope.phixivImages === true,
          artworkGrants: scope.artworkGrants,
          project: (post) => projectMcpCard(post, scope),
        }
      : 'empty',
  );

  const blob = new Blob(parts, { type: 'application/x-ndjson' });
  await verifyBackup(blob);
  return { blob, count, content };
}

// バックアップの検査だけでは末尾や改行の変更を拾えない。
// 上書き前にはファイルを少しずつ読み、すべてのバイトを照合の対象にする。
async function digest(blob: Blob) {
  let hash = new ArrayBuffer(0);
  const block = 1024 * 1024;
  for (let i = 0; i < blob.size; i += block) {
    const bytes = await new Blob([hash, blob.slice(i, i + block)]).arrayBuffer();
    hash = await crypto.subtle.digest('SHA-256', bytes);
  }
  return new Uint8Array(hash).join('.');
}

async function checkTarget(handle: Target, previous?: ExportRecord) {
  if ((await handle.queryPermission({ mode: 'readwrite' })) !== 'granted')
    throw new Error('File access required');

  // 初回は空のファイルだけ、更新時は前回保存したままのファイルだけを許可する。
  const file = await handle.getFile();
  if (!previous) {
    if (file.size !== 0) throw new Error('A new, empty file is required');
  } else if (
    handle.name !== previous.state.name ||
    file.lastModified !== previous.modified ||
    (await digest(file)) !== previous.digest
  )
    throw new Error('Unexpected MCP file');
}

async function replace(handle: Target, blob: Blob, previous?: ExportRecord) {
  const expected = await digest(blob);
  const stream = await handle.createWritable();
  try {
    await stream.write(blob);

    // close するまで、書き込み先は一時ファイル。
    // 書き出し中に元のファイルが変更されていないか、確定の直前にもう一度調べる。
    await checkTarget(handle, previous);
    await stream.close();
  } catch (error) {
    await stream.abort().catch(() => {});
    throw error;
  }

  const saved = await handle.getFile();
  if ((await digest(saved)) !== expected) throw new Error('Could not verify MCP file');
  return { digest: expected, modified: saved.lastModified };
}

function exportOptions(scope: McpScope) {
  const [tag] = normalizeTags([scope.tag]);
  if (!tag || (scope.phixiv && !phixivAvailable) || (scope.phixivImages && scope.phixiv !== true))
    throw new Error('Invalid MCP export settings');
  return { tag, ...sharingOptions(scope) };
}

export function startMcpExport(file: FileSystemFileHandle, scope: McpScope): Promise<McpState> {
  return exclusive(async () => {
    const options = exportOptions(scope);
    if (!/\.jsonl$/i.test(file.name) || (await current())) throw new Error('Invalid MCP export settings');

    const handle = file as Target;

    await checkTarget(handle);
    const { blob, count, content } = await snapshot(options);
    const state = {
      ...options,
      name: handle.name,
      count,
      updatedAt: Date.now(),
      revision: crypto.randomUUID(),
    };

    // 書き出しを始める前に出力先を記録する。途中で画面を閉じても、
    // 次に開いたときにどのファイルを確認すべきか分かるようにする。
    const pending = { ...state, problem: true, unverified: true };
    await setMeta(key, {
      handle,
      state: pending,
      content,
      digest: '',
      modified: -1,
    } satisfies ExportRecord);

    try {
      const identity = await replace(handle, blob);
      await setMeta(key, { handle, state, content, ...identity } satisfies ExportRecord);
      return state;
    } catch {
      // 再読み込みや設定保存に失敗しても、ファイルはすでに確定している場合がある。
      // 内容を確認できないファイルは消去も更新もせず、利用者に確認を求める。
      return pending;
    }
  });
}

// 編集中の自動更新は許す。別のタブで停止・再開または範囲変更されていたら、古い画面から上書きしない。
function sameExport(entry: ExportRecord | undefined, previous: McpState): entry is ExportRecord {
  return (
    !!entry &&
    !entry.state.paused &&
    !entry.state.unverified &&
    previous.name === entry.state.name &&
    previous.revision === entry.state.revision &&
    (previous.revision !== undefined || previous.updatedAt === entry.state.updatedAt)
  );
}

export function mcpEditLimits(previous: McpState) {
  return withMcpExport(async (entry) => {
    if (!sameExport(entry, previous)) throw new Error('MCP settings changed');
    return {
      tag: !!entry.inbox,
      memos: !!entry.inbox?.allowed.includes('replace'),
    };
  });
}

export function changeMcpExport(previous: McpState, input: McpScope): Promise<McpState> {
  return withMcpExport(async (entry) => {
    const options: ExportSettings = exportOptions(input);
    // 依頼ファイルとCLIのタグ、置き換えの前提となるメモ共有は、受信箱の利用中には変えない。
    if (
      !sameExport(entry, previous) ||
      (entry.inbox &&
        (entry.state.tag !== options.tag || (entry.inbox.allowed.includes('replace') && !options.memos)))
    )
      throw new Error('MCP settings changed');
    // 作品ごとの許可はフォームから受け取らず、同じタグ・同じリンク設定のときだけ引き継ぐ。
    const { tag, phixiv, phixivImages, artworkGrants } = entry.state;
    if (
      phixiv &&
      options.phixiv &&
      tag === options.tag &&
      phixivImages === options.phixivImages &&
      artworkGrants
    )
      options.artworkGrants = artworkGrants;
    return updateExport(entry, options);
  });
}

// 表示後に共有先や作品が変更されていないか、書き出しと同じロック内で確認する。
export function setLocalArtworkGrant(
  currentRevision: string | undefined,
  post: Favorite,
  permitted: boolean,
): Promise<McpState> {
  return withMcpExport(async (entry) => {
    const id = artworkSharingId(post);
    if (
      !entry ||
      entry.state.paused ||
      entry.state.unverified ||
      !currentRevision ||
      entry.state.revision !== currentRevision ||
      !entry.state.phixiv ||
      !id
    )
      throw new Error('MCP settings changed');
    const { entries } = await readBackupBatch(IDBKeyRange.only(post.id), {
      articles: false,
      project: (saved) => saved,
    });
    const saved = entries[0]?.post;
    if (
      !saved ||
      saved.updatedAt !== post.updatedAt ||
      artworkSharingId(saved) !== id ||
      !projectMcpCard(saved, entry.state)
    )
      throw new Error('Shared artwork changed');
    const state = await updateExport(entry, {
      ...exportOptions(entry.state),
      artworkGrants: changeArtworkGrants(entry.state, id, permitted),
    });
    if (state.problem) throw new Error('Could not verify MCP file');
    return state;
  });
}

async function updateExport(entry: ExportRecord, options: ExportSettings): Promise<McpState> {
  const { handle } = entry;
  if ((await handle.queryPermission({ mode: 'readwrite' })) === 'prompt')
    await handle.requestPermission({ mode: 'readwrite' });
  await checkTarget(handle, entry);
  const { blob, count, content } = await snapshot(options);
  const state = {
    ...options,
    name: handle.name,
    count,
    updatedAt: Date.now(),
    revision: crypto.randomUUID(),
  };
  // ファイル確定後に状態の記録が中断しても、以前の範囲で自動更新を再開させない。
  const pending = { ...state, problem: true, unverified: true };
  await setMeta(key, { ...entry, state: pending });
  try {
    const identity = await replace(handle, blob, entry);
    await setMeta(key, { ...entry, ...identity, state, content });
    return state;
  } catch {
    // 旧ファイルがそのまま残る場合にだけ、元の設定からやり直せるようにする。
    try {
      await checkTarget(handle, entry);
      entry.state.problem = true;
      await setMeta(key, entry);
      return entry.state;
    } catch {
      return pending;
    }
  }
}

// 受信箱は現在の共有設定にだけ紐付ける。共有の停止・再開で以前の権限は引き継がない。
export function withMcpExport<T>(work: (entry: ExportRecord | undefined) => Promise<T>) {
  return exclusive(async () => work(await current()));
}

export function verifyMcpSource(entry: ExportRecord) {
  return checkTarget(entry.handle, entry);
}

// PCのJSONL受信は従来の操作だけを許可する。クラウド専用の許可は持ち込まない。
const localOperations: readonly WriteOp[] = ['bookmark', 'note', 'tags', 'append', 'replace'];
export function setupInbox(file: FileSystemFileHandle, allowed: WriteOp[], automatic: boolean) {
  return withMcpExport(async (entry) => {
    if (
      !entry ||
      entry.inbox ||
      entry.state.paused ||
      entry.state.unverified ||
      entry.state.problem ||
      !allowed.length ||
      allowed.some((op) => !localOperations.includes(op)) ||
      (allowed.includes('replace') && !entry.state.memos) ||
      !/\.jsonl$/i.test(file.name) ||
      (await file.isSameEntry(entry.handle))
    )
      throw new Error('Invalid inbox');
    await checkTarget(entry.handle, entry);
    const target = file as Target;
    await checkTarget(target);
    const id = crypto.randomUUID();
    const header = { format: 'truefav-inbox', version: 1, key: id, tag: entry.state.tag };
    await replace(target, new Blob([JSON.stringify(header) + '\n']));
    entry.inbox = { key: id, handle: file, allowed: [...allowed], automatic, done: [] };
    await setMeta(key, entry);
  });
}

export function stopInbox(id: string) {
  return withMcpExport(async (entry) => {
    if (entry?.inbox?.key !== id) return;
    delete entry.inbox;
    await setMeta(key, entry);
  });
}

export function acknowledgeMcpFile(displayed: McpState): Promise<McpState | undefined> {
  return exclusive(async () => {
    const state = (await current())?.state;

    // 別のタブで開始し直した場合、新しい設定はそのまま表示する。
    if (!state?.unverified || state.name !== displayed.name || state.updatedAt !== displayed.updatedAt)
      return state;

    await setMeta(key, undefined);
  });
}

// 連携のない版を挟んだ後に、利用者が知らないまま新しいカードの共有が再開しないようにする。
// 記録だけを変更する。出力済みのファイルを空にするのは、本人が停止を選んだときに限る。
export function pauseMcpExport(): Promise<McpState | undefined> {
  return exclusive(async () => {
    const entry = await current();
    if (!entry || entry.state.unverified || entry.state.paused) return entry?.state;
    entry.state.paused = true;
    await setMeta(key, entry);
    return entry.state;
  });
}

export function refreshMcpExport(userRequested = false): Promise<McpState | undefined> {
  return exclusive(async () => {
    const entry = await current();
    if (!entry) return;
    const { handle, state } = entry;
    if (state.unverified || state.paused) return state;

    try {
      // 自動更新のたびに権限の確認画面を出さない。再確認は手動で更新するときに限る。
      if (userRequested && (await handle.queryPermission({ mode: 'readwrite' })) === 'prompt') {
        await handle.requestPermission({ mode: 'readwrite' });
      }

      await checkTarget(handle, entry);
      const { blob, count, content } = await snapshot(state);

      // 共有内容が同じならファイルは書き直さず、前回のエラー表示だけ解除する。
      if (entry.content === content) {
        if (!state.problem) return state;
      } else {
        Object.assign(entry, await replace(handle, blob, entry), { content });
        state.count = count;
        state.updatedAt = Date.now();
      }
      delete state.problem;
    } catch {
      state.problem = true;
    }

    await setMeta(key, entry);
    return state;
  });
}

export function stopMcpExport(): Promise<boolean> {
  return exclusive(async () => {
    const entry = await current();
    if (!entry) return true;
    if (entry.state.unverified) return false;

    // ファイルを空にする前に自動更新を止める。
    // 権限の取り消しや外部での編集で書き込めなくても、次回の更新で共有を再開しない。
    await setMeta(key, undefined);

    try {
      await checkTarget(entry.handle, entry);
      await replace(entry.handle, (await snapshot()).blob, entry);
      return true;
    } catch {
      // 自動更新は停止済みだが、ファイルには前の共有内容が残っている可能性がある。
      return false;
    }
  });
}
