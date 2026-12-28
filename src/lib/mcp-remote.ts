import { matchesRemoteCard } from './mcp-scope';
import type { Favorite } from './types';
import { artworkSharingId, changeArtworkGrants, phixivAvailable } from './phixiv';
import { type RemoteScope } from './mcp-remote-index';
import { allowsRemoteOperation } from './mcp-remote-permissions';
import { type SplitOptions } from './mcp-split';
import { sharingExpiresAt, type ShareDays } from './mcp-duration';
import { getMeta, setMeta, readBackupBatch } from './repository';
import { startAllowedOperations } from './mcp-auto';
import { inProfile } from './profile-context';
import {
  remoteKey,
  type RemotePublisher,
  exclusive,
  remoteOrigin,
  secret,
  send,
  command,
  activeSharing,
  requireEntry,
  type RemoteView,
} from './mcp-remote-connection';
import {
  publish,
  UnsupportedSharingPeriod,
  UnsupportedPhixiv,
  UnsupportedPhixivImages,
  StaleRemoteSettings,
  PendingRemoteRequests,
  AutoApplyUnavailable,
  prepareSharing,
} from './mcp-remote-publish';
import { pending } from './mcp-remote-changes';

export { supportedAutoOps, type AutoOp } from './mcp-auto';
export {
  type RemotePublisher,
  remoteOrigin,
  connectRemoteLinks,
  type PublisherIssue,
  publisherIssue,
  DropboxStorageFull,
  remoteState,
} from './mcp-remote-connection';
export {
  detailUsage,
  UnsupportedSharingPeriod,
  UnsupportedSplit,
  UnsupportedPhixiv,
  UnsupportedPhixivImages,
  UnsupportedSettingsChange,
  UnsupportedCheckOnly,
  StaleRemoteSettings,
  PendingRemoteRequests,
  AutoApplyUnavailable,
} from './mcp-remote-publish';
export {
  type BackgroundDelivery,
  receiveRemoteAuto,
  startRemoteAutoApply,
  remoteNotificationConnection,
  remoteNoticeIdentity,
  remoteAutoScope,
  matchesFailedAutoScope,
  remotePendingFingerprints,
  inspectRemote,
  remoteReviewReasons,
  decideRemote,
  approveRemoteBatch,
} from './mcp-remote-changes';

// 確認時に見ていた接続・設定・作品に対してだけ許可を追加する。
// 取り消しは更新エラー中も受け付け、再送時にも端末側の取り消しを優先する。
export function setRemoteArtworkGrant(current: RemoteView, post: Favorite, permitted: boolean) {
  return exclusive(async () => {
    const entry = await requireEntry(current.key, permitted);
    const { state } = entry;
    const id = artworkSharingId(post);
    if (
      !id ||
      state.paused ||
      !state.phixiv ||
      entry.origin !== current.origin ||
      state.settingsRevision !== current.settingsRevision
    )
      throw new StaleRemoteSettings();
    if (permitted) {
      const supported = await send(entry.origin, 'capabilities', '{}');
      if (!phixivAvailable || supported.phixivPerWork !== true || supported.phixiv !== true)
        throw new UnsupportedPhixiv();
      if (state.phixivImages && supported.phixivImages !== true) throw new UnsupportedPhixivImages();
      const { entries } = await readBackupBatch(IDBKeyRange.only(post.id), {
        articles: false,
        project: (saved) => saved,
      });
      const saved = entries[0]?.post;
      if (
        !saved ||
        saved.updatedAt !== post.updatedAt ||
        artworkSharingId(saved) !== id ||
        !matchesRemoteCard(saved, state)
      )
        throw new StaleRemoteSettings();
    }
    state.artworkGrants = changeArtworkGrants(state, id, permitted);
    state.settingsRevision = crypto.randomUUID();
    state.unverified = true;
    await setMeta(remoteKey, entry);
    await publish(entry, true);
  });
}

// 新しい設定で索引全体を用意できた時だけ、端末に希望した設定を確定して再送する。
// 旧設定との混在を避けるため分割ファイルの再利用情報や容量統計は持ち越さない。
export function changeRemoteSettings(
  current: RemoteView,
  input: RemoteScope,
  shareDays: ShareDays,
  details?: SplitOptions,
) {
  const split = details === undefined ? undefined : { ...details };
  return exclusive(async () => {
    const old = await requireEntry(current.key, false);
    if (
      old.state.paused ||
      old.origin !== current.origin ||
      old.state.settingsRevision !== current.settingsRevision
    )
      throw new StaleRemoteSettings();
    const previous = old.state;
    const artworkGrants =
      previous.phixiv &&
      input.phixiv &&
      previous.phixivImages === input.phixivImages &&
      previous.all === input.all &&
      previous.tag === input.tag
        ? previous.artworkGrants
        : undefined;
    const { body, allowed, options, transport } = await prepareSharing(
      old.origin,
      input,
      shareDays,
      split,
      true,
      artworkGrants,
    );
    if (
      old.inbox.allowed.some((op) => !allowsRemoteOperation(allowed, op)) &&
      !old.state.problem &&
      !old.state.unverified &&
      sharingExpiresAt(old.state) > Date.now()
    ) {
      const waiting = await pending(old);
      if (waiting.some((row) => !allowed.includes(row.op) && !old.inbox.done.includes(row.requestId)))
        throw new PendingRemoteRequests();
    }
    const entry: RemotePublisher = {
      origin: old.origin,
      token: old.token,
      ...transport,
      settingChange: true,
      state: {
        ...options,
        shareDays,
        ...(split && { split }),
        ...(artworkGrants && { artworkGrants }),
        settingsRevision: crypto.randomUUID(),
        updatedAt: old.state.updatedAt,
        digest: '',
        paused: false,
        problem: false,
        unverified: true,
      },
      inbox: {
        key: old.inbox.key,
        automatic: false,
        done: old.inbox.done,
        allowed,
        ...(old.inbox.outcomes?.length && { outcomes: old.inbox.outcomes }),
        ...(old.inbox.recent && { recent: old.inbox.recent }),
        ...(old.inbox.receivedAt && { receivedAt: old.inbox.receivedAt }),
      },
    };
    await setMeta(remoteKey, entry);
    await publish(entry, true, body);
    await enableOnConnection(entry);
  });
}

export function pairRemote(
  server: string,
  code: string,
  input: RemoteScope,
  shareDays: ShareDays = 7,
  details?: SplitOptions,
) {
  const split = details === undefined ? undefined : { ...details };
  return exclusive(async () => {
    if (input.phixiv && !phixivAvailable) throw new UnsupportedPhixiv();
    if (await getMeta(remoteKey)) throw new Error('MCP already connected');
    const origin = remoteOrigin(server);
    const storage = remoteKey + ':' + origin;
    const verifier = secret(sessionStorage.getItem(storage));
    const credentials = { code: secret(code.trim()), verifier };
    const { allowed, options, body, transport } = await prepareSharing(origin, input, shareDays, split);
    const response =
      shareDays === 7
        ? await send(origin, 'pair', JSON.stringify(credentials))
        : await send(origin, 'pair-extended', JSON.stringify({ ...credentials, shareDays }));
    if (shareDays !== 7 && response.shareDays !== shareDays) throw new UnsupportedSharingPeriod();
    const entry: RemotePublisher = {
      origin,
      token: secret(response.token),
      ...transport,
      state: {
        ...options,
        shareDays,
        ...(split && { split }),
        updatedAt: 0,
        digest: '',
        paused: false,
        problem: false,
        unverified: true,
      },
      inbox: { key: crypto.randomUUID(), allowed, automatic: false, done: [] },
    };
    // 初回送信の結果が不明でも同じ接続を解除・更新できるよう、送信前に端末に記録する。
    await setMeta(remoteKey, entry);
    sessionStorage.removeItem(storage);
    await publish(entry, true, body);
    await enableOnConnection(entry);
  });
}

export function refreshRemote(id?: string, force = !!id) {
  return exclusive(async () => {
    const entry = id ? await requireEntry(id, false) : await getMeta<RemotePublisher>(remoteKey);
    if (id && entry?.state.paused) throw new Error('MCP not active');
    // 旧接続には本人の「今すぐ更新」でだけ対応を追加する。通常の同期では再送しない。
    if (
      id &&
      force &&
      entry?.state.split &&
      !entry.state.longChecklist &&
      allowsRemoteOperation(entry.inbox.allowed, 'check')
    ) {
      const supported = await send(entry.origin, 'capabilities', '{}').catch(() => undefined);
      if (supported?.split === 2 && supported.longChecklist === true) entry.state.longChecklist = true;
    }
    if (entry) await publish(entry, force);
  });
}

// 許可した書き込みは、この端末で接続が確定した時点より後のものから反映する。
async function enableOnConnection(entry: RemotePublisher) {
  if (!entry.inbox.allowed.length) return;
  const active = () => activeSharing(entry) && !entry.settingChange && !inProfile();
  try {
    if (!active()) throw new AutoApplyUnavailable();
    const { serverTime } = await send(entry.origin, 'pending', '{"clock":true}', entry.token);
    if (!active() || !startAllowedOperations(entry, serverTime)) throw new AutoApplyUnavailable();
    await setMeta(remoteKey, entry);
  } catch {
    // 接続は有効。時刻が分かるまで手動確認を残し、次の前面受信で開始を再試行する。
    throw new AutoApplyUnavailable();
  }
}

export function inviteRemote(id: string) {
  return exclusive(async () => {
    const entry = await requireEntry(id);
    // 一覧を編集した直後の接続でも、共有を外したカードを先に取り除く。
    await publish(entry, false);
    return secret((await send(entry.origin, 'invite', '{}', secret(entry.token))).code);
  });
}

export function disconnectRemote(id: string) {
  return exclusive(async () => {
    const entry = await requireEntry(id, false);
    // オフラインでも送信・承認を先に止める。解除を確認できるまでは端末側に再試行手段を残す。
    entry.state.paused = true;
    await setMeta(remoteKey, entry);
    const result = await command(entry, 'disconnect');
    await setMeta(remoteKey, undefined);
    return result.cleared === true;
  });
}

export function forgetRemote(id: string) {
  return exclusive(async () => {
    const entry = await requireEntry(id, false);
    if (!entry.state.paused) throw new Error('Still active');
    await setMeta(remoteKey, undefined);
  });
}
