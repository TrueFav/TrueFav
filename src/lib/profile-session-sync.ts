import { profiles, sameDescriptor, type Profile } from './profiles';
import { profileCredentials, type ProfileAuth } from './profile-accounts';
import { profileStore } from './profile-cloud-store';
import { syncProfile } from './profile-sync';
import { onPinsChanged } from './pins';
import {
  getMeta,
  LAST_SYNC_KEY,
  resolveMemoConflict,
  subscribe,
  type PendingMemoConflict,
} from './repository';
import { uiText } from './i18n';
import { userErrorMessage } from './user-error';
import type { SyncState } from './sync-progress';

interface Options {
  auth?: ProfileAuth;
  onBytes?: (bytes: number) => void;
  onStatus(state: SyncState): void;
  onInvalid(): void;
  onIdleChanged?(idle: number): void;
}

// 一つの開いた一覧に対して一つだけ起動。端末の認証と画面更新以外は各版で共通にする。
export function profileSessionSync(p: Profile, key: CryptoKey | undefined, options: Options) {
  let active: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let repeat = false;
  let stopped = false;
  let conflicts: PendingMemoConflict[] = [];
  let state: SyncState = { status: 'local' };
  const send = (next: SyncState) => {
    state = next;
    if (!stopped) options.onStatus(next);
  };
  function syncing() {
    send({ ...state, status: 'syncing', message: undefined });
  }
  async function sync() {
    if (stopped || conflicts.length) return;
    clearTimeout(timer);
    if (active) {
      repeat = true;
      return;
    }
    const controller = new AbortController();
    active = controller;
    const alive = () => {
      if (stopped || controller.signal.aborted || !p.enabled) throw new Error('Inactive profile');
    };
    try {
      const row = (await profiles()).find((r) => r.descriptor.id === p.descriptor.id);
      controller.signal.throwIfAborted();
      if (
        !row ||
        row.account !== p.account ||
        row.writer !== p.writer ||
        !sameDescriptor(p.descriptor, row.descriptor)
      )
        throw new Error('Profile changed');
      p.enabled = row.enabled;
      if (!p.account || !p.enabled) {
        state = { status: 'local' };
        return;
      }
      syncing();
      const account = await profileCredentials(p.account, options.auth);
      alive();
      const store = profileStore(account, controller.signal, options.onBytes);
      const pending = await syncProfile(p, key, store, alive);
      alive();
      const lastSynced = await getMeta<string>(LAST_SYNC_KEY);
      alive();
      conflicts = pending;
      state = {
        status: 'connected',
        provider: account.provider,
        address: account.address,
        lastSynced,
        pendingMemoCount: conflicts.length,
      };
    } catch (error) {
      if (!controller.signal.aborted)
        state = {
          ...state,
          status: 'error',
          message: userErrorMessage(
            error,
            uiText(
              'メインの「プロファイル」で接続先を確認してください。',
              'Check the account under Profiles in the main library.',
            ),
          ),
        };
    } finally {
      active = undefined;
      if (!controller.signal.aborted) send(state);
      if (repeat) {
        repeat = false;
        schedule();
      }
    }
  }
  function schedule() {
    if (stopped || !p.enabled || conflicts.length) return;
    clearTimeout(timer);
    if (!active) syncing();
    timer = setTimeout(() => void sync(), 1600);
  }
  async function choose(c: PendingMemoConflict, choice: 'local' | 'remote') {
    if (stopped || c !== conflicts[0]) return;
    await resolveMemoConflict(c, choice);
    conflicts = conflicts.filter((row) => row !== c);
    if (!conflicts.length) await sync();
    else send({ ...state, pendingMemoCount: conflicts.length });
  }
  // 設定変更の途中で送信を再開せず、保存済みの割り当てを読み直す。
  async function changed() {
    active?.abort();
    clearTimeout(timer);
    repeat = false;
    const row = (await profiles()).find((r) => r.descriptor.id === p.descriptor.id);
    if (stopped) return;
    if (!row || row.writer !== p.writer || !sameDescriptor(row.descriptor, p.descriptor))
      return options.onInvalid();
    p.enabled = row.enabled;
    p.account = row.account;
    options.onIdleChanged?.(row.idle);
    p.idle = row.idle;
    if (!row.enabled) send({ status: 'local' });
    else schedule();
  }
  const channel =
    typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('truefav-profile-options') : undefined;
  if (channel) channel.onmessage = () => void changed().catch(options.onInvalid);
  // 受信した内容の反映から再び全件取得を始めない。
  const unsubscribe = subscribe((_, received) => {
    if (!received) schedule();
  });
  const offPins = onPinsChanged((received) => {
    if (!received) schedule();
  });
  const online = () => void sync();
  window.addEventListener('online', online);
  window.addEventListener('pagehide', stop, { once: true });
  function stop() {
    stopped = true;
    active?.abort();
    clearTimeout(timer);
    channel?.close();
    unsubscribe();
    offPins();
    window.removeEventListener('online', online);
    window.removeEventListener('pagehide', stop);
  }
  return {
    sync,
    choose,
    stop,
    get state() {
      return state;
    },
    get conflict() {
      return conflicts[0];
    },
    get running() {
      return !!active;
    },
  };
}

export type ProfileSessionSync = ReturnType<typeof profileSessionSync>;
