import { phixivAvailable, validArtworkId } from './phixiv';
import { officialServer, publisherSource } from './mcp-publisher';
import { prepareRemoteIndex, type RemoteScope } from './mcp-remote-index';
import { allowsRemoteOperation, remotePermissions } from './mcp-remote-permissions';
import { prepareSplitIndex, splitDigest, type SplitOptions } from './mcp-split';
import { preparePagedIndex } from './mcp-paged';
import { shareDaysOptions, sharingExpiresAt, type ShareDays } from './mcp-duration';
import { setMeta } from './repository';
import { normalizeTags } from './validation';
import {
  remoteKey,
  type RemotePublisher,
  PublisherFailure,
  publisherIssue,
  secret,
  send,
  command,
} from './mcp-remote-connection';

const day = 86_400_000;
function scope(input: RemoteScope, source?: RemoteScope['source']): RemoteScope {
  const tag = input.all === true ? '' : normalizeTags([input.tag])[0];
  if (
    (input.all === true ? input.tag !== '' : input.all !== undefined || !tag) ||
    typeof input.files !== 'boolean' ||
    typeof input.memos !== 'boolean' ||
    (input.phixiv !== undefined && input.phixiv !== true) ||
    (input.phixivImages !== undefined && (input.phixivImages !== true || !input.phixiv)) ||
    !Array.isArray(input.allowed) ||
    input.allowed.some((op) => !remotePermissions.includes(op)) ||
    (!input.memos && (input.allowed.includes('replace') || input.allowed.includes('check')))
  )
    throw new Error('Invalid scope');
  return {
    tag,
    ...(input.all && { all: input.all }),
    files: input.files,
    memos: input.memos,
    ...(input.phixiv === true && { phixiv: true as const }),
    ...(input.phixivImages === true && { phixivImages: true as const }),
    allowed: [...new Set(input.allowed)].filter((op) => op !== 'check' || !input.allowed.includes('replace')),
    // 初回も更新時も同じキー順で直列化し、差分がないときに再送しない。
    ...(source && { source }),
  };
}

type PreparedSplit = Awaited<ReturnType<typeof preparePagedIndex>>;
type Prepared = Awaited<ReturnType<typeof prepareRemoteIndex>> | PreparedSplit;

function prepare(
  scope: RemoteScope,
  split?: SplitOptions,
  compact = false,
  boundaries?: string[],
  paged = false,
  grants?: string[],
  longChecklist = false,
): Promise<Prepared> {
  // 許可IDの一覧は端末から出さない。個別許可のない旧設定からの更新では、
  // 旧サーバーが全作品のリンクを生成しないよう、従来のフラグも送らない。
  const ids = scope.phixiv && phixivAvailable && Array.isArray(grants) ? grants.filter(validArtworkId) : [];
  const wire = { ...scope };
  if (!ids.length) {
    delete wire.phixiv;
    delete wire.phixivImages;
  }
  if (split && paged) return preparePagedIndex(wire, split, undefined, boundaries, ids, longChecklist);
  return split === undefined
    ? prepareRemoteIndex(wire, ids)
    : prepareSplitIndex(wire, split, undefined, compact, boundaries, ids, longChecklist);
}

async function publishParts(entry: RemotePublisher, result: PreparedSplit) {
  const { state, reusableParts } = entry;
  const files =
    'files' in result
      ? result.files
      : result.parts.map((text, slot) => ({ slot, text, hash: result.hashes[slot] }));
  // 「今すぐ更新」は必ず索引と期限を更新する。前回失敗時の復旧では詳細も全件送り直す。
  const reuse = !state.problem && !state.unverified && !!reusableParts?.length;
  const started = await command(entry, 'split-start', result.text, undefined, reuse);
  const proof = secret(started.upload);
  // サーバー・端末の双方で前回完了分と一致する番号だけを省く。
  const skip = new Set(reuse && Array.isArray(started.reuse) ? started.reuse : []);
  const hashes: string[] = [];
  for (const { slot, text, hash } of files) {
    hashes[slot] = hash;
    if (skip.has(slot) && hash === reusableParts?.[slot]) continue;
    // 応答を受け取れなかった番号だけを、同じ転送コードで1回再試行する。
    // HTTPエラー・容量不足・時間切れや、開始・確定の操作は自動再送しない。
    const sendPart = () => command(entry, 'split-part/' + slot, text, proof);
    try {
      await sendPart();
    } catch (error) {
      if (!(error instanceof PublisherFailure && error.retryPart)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 300));
      await sendPart();
    }
  }
  await command(entry, 'split-finish', '{}', proof);
  if (reusableParts) entry.reusableParts = hashes;
}

export function detailUsage(parts: string[]) {
  const encoder = new TextEncoder();
  const sizes = parts.map((part) => encoder.encode(part).byteLength);
  return {
    detailBytes: sizes.reduce((total, bytes) => total + bytes, 0),
    largestPartBytes: Math.max(0, ...sizes),
    detailParts: parts.length,
  };
}

export async function publish(entry: RemotePublisher, force: boolean, prepared?: Prepared) {
  const state = entry.state;
  if (state.paused) return;
  try {
    const result =
      prepared ??
      (await prepare(
        // 初回・設定変更時に確定した共有元だけを保つ。旧接続の通常更新では追加しない。
        scope(
          { ...state, allowed: entry.inbox.allowed },
          entry.origin === officialServer ? state.source : undefined,
        ),
        state.split,
        entry.compact,
        entry.boundaries,
        entry.paged,
        state.artworkGrants,
        state.longChecklist,
      ));
    const { text: body, count, total } = result;
    const stats = {
      sharedCount: count,
      totalCount: total,
      sharedBytes: 'indexBytes' in result ? result.indexBytes : new TextEncoder().encode(body).byteLength,
      indexPages: 'pages' in result ? result.pages.length : undefined,
      catalogBytes: 'pages' in result ? new TextEncoder().encode(body).byteLength : undefined,
      ...('parts' in result && detailUsage(result.parts)),
    };
    // 分割時は各詳細ファイルのハッシュも索引に含む。抜粋の外だけが変わっても更新する。
    const digest = await splitDigest(body);
    // 内容が同じ場合、期限の前日までは通信せず、旧版の統計も同じダイジェストから補う。
    if (
      !force &&
      !state.problem &&
      !state.unverified &&
      digest === state.digest &&
      Date.now() < sharingExpiresAt(state) - day
    ) {
      if (
        state.totalCount !== total ||
        state.sharedBytes !== stats.sharedBytes ||
        state.largestPartBytes !== stats.largestPartBytes ||
        state.sharedCount !== count
      ) {
        Object.assign(state, stats);
        await setMeta(remoteKey, entry);
      }
      return;
    }
    if (entry.settingChange) {
      if (!prepared && entry.inbox.allowed.includes('check')) {
        const supported = await send(entry.origin, 'capabilities', '{}');
        if (supported.checkOnly !== true) throw new UnsupportedCheckOnly();
      }
      // 期間の変更で古い索引が復活しないよう、先に旧共有と未使用の招待だけを停止する。
      // 応答を失った場合も、同じ設定で再実行できる。発行済みのOAuth認可は維持する。
      const shareDays = state.shareDays ?? 7;
      const confirmed = await command(entry, 'settings', JSON.stringify({ shareDays }));
      if (confirmed.shareDays !== shareDays) throw new UnsupportedSettingsChange();
    }
    if ('parts' in result) {
      await publishParts(entry, result);
      if (entry.compact) entry.boundaries = result.boundaries;
    } else await command(entry, 'publish', body);
    delete entry.settingChange;
    delete state.problemReason;
    delete state.suspensionConfirmed;
    Object.assign(state, { ...stats, updatedAt: Date.now(), digest, problem: false, unverified: false });
    await setMeta(remoteKey, entry);
  } catch (error) {
    state.problem = true;
    state.problemReason = publisherIssue(error);
    delete state.suspensionConfirmed;
    // 容量超過などで新しい索引を送れないときも、以前の内容へのアクセスは止める。
    // 通信自体が失敗した場合は、古い共有が残り得ることを設定画面で案内する。
    if (state.updatedAt || state.split || entry.settingChange) {
      const stopped = await command(entry, 'suspend').catch(() => undefined);
      if (stopped) state.suspensionConfirmed = true;
    }
    await setMeta(remoteKey, entry);
    throw error;
  }
}

export class UnsupportedSharingPeriod extends Error {}
export class UnsupportedSplit extends Error {}
export class UnsupportedPhixiv extends Error {}
export class UnsupportedPhixivImages extends Error {}
export class UnsupportedSettingsChange extends Error {}
export class UnsupportedCheckOnly extends Error {}
export class StaleRemoteSettings extends Error {}
export class PendingRemoteRequests extends Error {}
export class AutoApplyUnavailable extends Error {}

// 初回と変更の両方で、新しい形式を送る前に接続先の対応を確認する。
export async function prepareSharing(
  origin: string,
  input: RemoteScope,
  shareDays: ShareDays,
  split: SplitOptions | undefined,
  changing = false,
  artworkGrants?: string[],
) {
  if (input.phixiv && !phixivAvailable) throw new UnsupportedPhixiv();
  if (!shareDaysOptions.includes(shareDays)) throw new UnsupportedSharingPeriod();
  const selected = scope(input);
  // 設定画面の値や前の接続の種類を引き継がず、確定時の環境と接続先を照合する。
  const source = publisherSource(origin);
  let compact = false;
  let paged = false;
  let reuse = false;
  let longChecklist = false;
  const checkOnly = selected.allowed.includes('check');
  if (changing || shareDays !== 7 || split || selected.phixiv || checkOnly || source) {
    const supported = await send(origin, 'capabilities', '{}').catch(() => undefined);
    if (source && supported?.shareSource === true) selected.source = source;
    if (checkOnly && supported?.checkOnly !== true) throw new UnsupportedCheckOnly();
    if (changing && supported?.settings !== true) throw new UnsupportedSettingsChange();
    if (selected.phixiv && (supported?.phixiv !== true || supported.phixivPerWork !== true))
      throw new UnsupportedPhixiv();
    if (selected.phixivImages && supported?.phixivImages !== true) throw new UnsupportedPhixivImages();
    if (split && supported?.split !== 2) throw new UnsupportedSplit();
    longChecklist =
      !!split && supported?.longChecklist === true && allowsRemoteOperation(selected.allowed, 'check');
    compact = !!split && supported?.compact === true;
    paged = compact && supported?.paged === true;
    reuse = !!split && supported?.reuse === true;
    if (shareDays !== 7 && (!Array.isArray(supported?.shareDays) || !supported.shareDays.includes(shareDays)))
      throw new UnsupportedSharingPeriod();
  }
  const body = await prepare(selected, split, compact, undefined, paged, artworkGrants, longChecklist);
  const { allowed, ...options } = selected;
  return {
    body,
    allowed,
    options: { ...options, ...(longChecklist && { longChecklist: true as const }) },
    transport: {
      ...(compact && { compact: true as const }),
      ...(paged && { paged: true as const }),
      ...(reuse && { reusableParts: [] as string[] }),
    },
  };
}
