import { cloudAdapter } from '../integrations/cloud';
import { deadline } from '../integrations/cloud/adapter';
import { syncArticles } from './article-sync';
import { sameDaily } from './daily-fields';
import {
  assertCloudConfigured,
  CloudUnauthorized,
  type CloudCredentials,
  type CloudProvider,
} from './cloud-auth';
import { canUploadOriginal, canReadOriginal, uploadOriginal, readOriginal } from './cloud-original';
import { webext } from './extension';
import { onPinsChanged } from './pins';
import { PinSync } from './pin-sync';
import { uiText } from './i18n';
import {
  changedReview,
  type MigrationApproval,
  type MigrationChoice,
  type MigrationReview,
} from './migration-review';
import {
  getMeta,
  markAllPending,
  articleChangeStamp,
  commitSyncResult,
  resolveMemoConflict,
  type PendingMemoConflict,
  subscribe,
} from './repository';
import {
  articleAccount,
  expiredSession,
  extensionAvailable,
  SyncAccount,
  type DeviceSession,
} from './sync-account';
import { MAX_MERGE_ATTEMPTS, ongoingChanges, SyncCards } from './sync-cards';
import { readSyncSummary, SYNC_SUMMARY_KEY, SyncChanges, type SyncSummary } from './sync-changes';
import { SyncReporter, type SyncState } from './sync-progress';
import { watchBackgroundSync } from './sync-background';
import { receiveSyncInput } from './sync-input';
import { watchSyncTab } from './sync-tabs';
import { CYCLE_TIMEOUT, errorMessage, SyncTransport } from './sync-transport';
import type { Favorite } from './types';
import { UserError } from './user-error';
import { SyncRecovery } from './sync-recovery';
import { beginWebLogin, isWebApp, type WebLogin } from './web-auth';

export { CREDENTIALS_KEY, articleAccount, activeSyncAccount, savedSyncProvider } from './sync-account';
export type { SyncState, SyncProgress } from './sync-progress';
export { parseAuthorizationResult } from './web-auth';
export type { PendingMemoConflict } from './repository';
export { parseStorageInfo, requireHttps } from '../integrations/cloud/remotestorage';

export const LOCK_NAME = 'truefav:remote-storage-owner';

let state: SyncState = { status: 'local' };
const listeners = new Set<(state: SyncState) => void>();

let owner: SyncOwner | undefined;
let lockAbort: AbortController | undefined;
let releaseLock: (() => void) | undefined;
let session = 0;
let tabs: ReturnType<typeof watchSyncTab> | undefined;

function publish(next: SyncState) {
  state = { ...next };
  if (owner && !owner.stopped && next.status !== 'standby') {
    tabs?.announce(next.status === 'connected' && next.pendingMemoCount ? 'review' : next.status);
  }
  for (const listener of listeners) listener({ ...state });
}

// Web Locks で選ばれた一つの管理画面だけが、接続・同期・再試行を担当する。
class SyncOwner {
  constructor(device?: DeviceSession) {
    this.account = new SyncAccount(device);
    this.transport = new SyncTransport(this.account, () => this.alive(), this.reporter);
    this.cards = new SyncCards(this.transport, this.reporter);
  }
  readonly account: SyncAccount;
  readonly reporter = new SyncReporter(
    () => (!this.stopped && owner === this && state.status === 'syncing' ? state : undefined),
    publish,
  );
  readonly transport: SyncTransport;
  readonly cards: SyncCards;
  private pins = new PinSync();
  private pinsEdited = false;

  get memoConflicts() {
    return this.cards.memoConflicts;
  }

  stopped = false;
  busy?: Promise<void>;
  private reconnecting?: Promise<void>;
  timer?: ReturnType<typeof setTimeout>;
  changingConnection = false;
  private lastSynced?: string;
  private summary?: SyncSummary;
  private lastFailure?: SyncState['lastFailure'];

  async initialize(login?: WebLogin, reason: NonNullable<SyncState['fullCheck']> = 'connection') {
    this.stopFileTransfers();
    this.changingConnection = true;
    try {
      this.lastSynced = await this.account.restore();
      this.summary = this.lastSynced
        ? readSyncSummary(await getMeta(SYNC_SUMMARY_KEY), this.lastSynced)
        : undefined;
      if (this.stopped) return;

      if (!this.account.credentials && !login) {
        this.show('local');
        return;
      }

      this.show('connecting');

      // Web版では認証画面から戻ったときに接続を再開する。
      if (login) await this.account.acceptLogin(login, () => this.alive());

      if (!this.account.credentials) return;
      await this.transport.refreshCredentials();
      await this.transport.prepareLibrary();
      if (this.stopped) return;

      await this.transport.attachCredentials();

      await this.prepareCardCheck();
      this.transport.attached = true;
      await this.synchronize(reason);
    } catch (error) {
      this.fail(error, !!login);
      // 起動時はまだ定期同期が始まっていない。Chromeの非対話認証だけを再試行する。
      if (
        !login &&
        !this.stopped &&
        !this.reconnecting &&
        !this.transport.attached &&
        this.account.retrySilentLogin(error)
      )
        this.scheduleRetry(30_000);
    } finally {
      this.changingConnection = false;
    }
  }

  private async prepareCardCheck() {
    this.pins = new PinSync();
    this.cards.pendingMigration = undefined;
    // グループ形式は必ず全カードから版を再構成して検証する。起動のたびに
    // 全件分の確認用の行を書かず、未送信の編集や競合の行だけをそのまま残す。
    const grouped = await this.cards.loadVersions(this.account.credentials!);
    if (!grouped) await markAllPending();
  }

  private show(
    status: SyncState['status'],
    message?: string,
    details: Pick<SyncState, 'driveRejected' | 'fullCheck' | 'recovery'> = {},
  ) {
    if (!this.stopped && status === 'syncing') this.reporter.start();
    else this.reporter.stop();
    // 期限は担当タブでの表示専用。タブ間通知には従来どおり状態だけを渡す。
    const expiresAt = this.account.webSession?.expiresAt;
    if (!this.stopped)
      publish({
        status,
        ...(status === 'error' && this.account.waitingForLogin ? { needsReconnect: true } : {}),
        ...(expiresAt && Number.isFinite(new Date(expiresAt).getTime()) ? { driveExpiresAt: expiresAt } : {}),
        ...details,
        address: this.account.credentials?.address,
        provider: this.account.credentials?.provider,
        lastSynced: this.lastSynced,
        ...(this.summary && { summary: this.summary }),
        ...(this.lastFailure && { lastFailure: this.lastFailure }),
        ...(status === 'error' &&
          this.cards.pendingMigration && {
            pendingMigrationCount: this.cards.pendingMigration.size,
          }),
        pendingMemoCount: this.memoConflicts.size,
        message,
      });
  }

  private fail(error: unknown, loginFailed = false) {
    this.transport.rs?.stopSync();
    // 再認証が必要な間は編集しても自動で画面遷移しない。認証に失敗した次は選択し直せる。
    const rejection = this.account.loginFailed(loginFailed);
    if (this.account.waitingForLogin) clearTimeout(this.timer);
    const details = rejection
      ? { driveRejected: true }
      : error instanceof SyncRecovery
        ? { recovery: error.advice }
        : {};
    const reason = rejection ?? errorMessage(error);
    if (this.account.credentials) this.lastFailure = { at: new Date().toISOString(), reason };
    this.show('error', reason, details);
  }

  private alive() {
    if (this.stopped) throw new UserError(uiText('同期画面を閉じました。', 'Sync window closed.'));
  }

  // 接続先を切り替えたら、開いたままの画面から古い許可で送受信できないようにする。
  private files = new AbortController();

  stopFileTransfers() {
    this.files.abort();
    this.files = new AbortController();
  }

  fileAccess() {
    const target = this.account.credentials;
    if (
      !target ||
      target.provider === 'remotestorage' ||
      !canUploadOriginal(target.provider) ||
      !this.transport.attached ||
      this.changingConnection ||
      this.stopped ||
      this.account.invalid ||
      state.status === 'error'
    )
      return;
    const connection = this.files.signal;
    const account = () => {
      this.transport.checkTransfer();
      const current = this.account.credentials;
      if (
        connection.aborted ||
        owner !== this ||
        this.changingConnection ||
        !this.transport.attached ||
        state.status === 'error' ||
        !current ||
        current.provider === 'remotestorage' ||
        current.provider !== target.provider ||
        current.address !== target.address ||
        current.clientId !== target.clientId ||
        current.accountId !== target.accountId
      )
        throw expiredSession();
      // スリープからの復帰直後は、定期同期より原本の取得の方が先になることがある。
      if (current.expiresAt && current.expiresAt <= Date.now() + 15_000) {
        const error = expiredSession();
        if (this.account.webSession?.needsLogin) {
          this.account.invalid = true;
          this.stopFileTransfers();
          this.fail(error);
        }
        throw error;
      }
      return current;
    };

    // 原本の転送は同期ライブラリを通らない。次の同期で認証を更新し、原本は自動再送しない。
    const transfer = async <T>(run: (current: CloudCredentials) => Promise<T>) => {
      const current = account();
      try {
        return await run(current);
      } catch (error) {
        // 前の接続や更新前のトークンに対する遅い応答で、今の接続を止めない。
        if (
          error instanceof CloudUnauthorized &&
          !connection.aborted &&
          this.account.credentials === current
        ) {
          this.account.invalid = true;
          this.stopFileTransfers();
          this.fail(error);
        }
        throw error;
      }
    };

    // 利用者が選んだ操作だけに、同期で更新済みの資格情報を渡す。画面には渡さない。
    return {
      address: target.address,
      provider: target.provider,
      canRead: (url: string) => canReadOriginal(target.provider, url),
      upload: (file: File, sha256: string, signal: AbortSignal) =>
        transfer((current) =>
          uploadOriginal(
            current,
            file,
            sha256,
            AbortSignal.any([connection, signal, AbortSignal.timeout(10 * 60_000)]),
          ),
        ),
      read: (url: string, signal: AbortSignal) =>
        transfer((current) =>
          readOriginal(current, url, AbortSignal.any([connection, signal, AbortSignal.timeout(120_000)])),
        ),
    };
  }

  async retry() {
    // 再接続中に手動同期が重なっても、同じキャッシュを二度消去しない。
    if (this.reconnecting) return this.reconnecting;
    if (this.changingConnection)
      throw new UserError(
        uiText('接続の処理中です。完了するまでお待ちください。', 'Wait for the connection to finish.'),
      );
    if (!this.account.credentials || this.stopped) return;
    if (this.busy) return this.busy;
    if (this.account.waitingForLogin) throw expiredSession();
    if (this.transport.attached) return this.synchronize();

    // オフラインでの起動や読み込み失敗の後は、接続先の準備からやり直す。
    clearTimeout(this.timer);
    this.reconnecting = this.initialize()
      .then(() => {
        if (state.status === 'error') throw new UserError(state.message);
      })
      .finally(() => {
        this.reconnecting = undefined;
        // 接続準備で失敗して同期処理に進めなかった場合も、自動再試行を続ける。
        if (!this.transport.attached && !this.stopped && this.account.credentials) this.scheduleRetry(30_000);
      });
    return this.reconnecting;
  }

  // 手動同期と定期同期が重なったら、進行中の処理の結果を両方に返す。
  synchronize(fullCheck?: SyncState['fullCheck'], approval?: MigrationApproval): Promise<void> {
    if (this.busy) return this.busy;
    if (!this.account.credentials || !this.transport.rs || !this.transport.attached || this.stopped)
      return Promise.resolve();

    clearTimeout(this.timer);
    this.pinsEdited = false;
    this.busy = this.runSync(fullCheck, approval)
      .catch((error) => {
        this.fail(error);
        throw error;
      })
      .finally(() => {
        this.busy = undefined;
        if (!this.stopped && this.account.credentials) this.scheduleRetry(this.pinsEdited ? 1500 : 30_000);
      });

    return this.busy;
  }

  // 同期の全体の流れ。カードと本文、ピンが揃ってから最終同期日時を更新する。
  private async runSync(fullCheck?: SyncState['fullCheck'], approval?: MigrationApproval) {
    const changes = new SyncChanges();
    this.show('syncing', undefined, fullCheck ? { fullCheck } : {});
    // 本文の転送中にカードや本文が編集されたときも、今回の同期内で照合し直す。
    for (let attempt = 0; attempt < MAX_MERGE_ATTEMPTS; attempt++) {
      this.alive();
      await this.transport.refreshCredentials();
      const posts = await this.cards.reconcilePosts(changes, attempt === 0 ? approval : undefined);
      const articleStamp = await articleChangeStamp();
      await this.syncDetails(posts);
      this.transport.checkTransfer();
      // 先にほかの端末の編集を取り込んでから変更前の版を照合する。
      // 保存があれば commitSyncResult が未送信分を検出し、同じ同期の次の周回で送る。
      if (attempt === 0 && !this.memoConflicts.size) {
        await receiveSyncInput(() => !this.stopped && owner === this && !this.memoConflicts.size);
        this.transport.checkTransfer();
      }
      this.reporter.report({ phase: 'finishing' });
      if (await this.saveSyncResult(articleStamp, changes, posts)) return;
    }
    throw ongoingChanges();
  }

  private async syncDetails(posts: Favorite[]) {
    // 保存先が変わったら、前の保存先で確認した記事の版を使い回さない。
    const account = this.account.credentials!;

    const storage = this.transport.remote;
    const timeout = uiText(
      '記事本文の同期が時間切れになりました。接続を確認して再試行してください。',
      'Article sync timed out. Check your connection and try again.',
    );

    const accountId = await articleAccount(account);
    await syncArticles(
      {
        get: (...args) => deadline(storage.get(...args), CYCLE_TIMEOUT, timeout),
        put: (...args) => deadline(storage.put(...args), CYCLE_TIMEOUT, timeout),
      },
      accountId,
      posts,
      () => this.transport.checkTransfer(),
      (details) => this.reporter.report({ phase: 'articles', ...details }),
    );
    if (account.provider === 'googledrive' || account.provider === 'dropbox') {
      this.transport.checkTransfer();
      this.pinsEdited = false;
      const message = uiText(
        'クラウドからの応答を待つ間に時間切れになりました。通信状態を確認してください。',
        'The cloud request timed out. Check your connection.',
      );
      await this.pins.sync(
        {
          get: (...args) => deadline(storage.get(...args), CYCLE_TIMEOUT, message),
          put: (...args) => deadline(storage.put(...args), CYCLE_TIMEOUT, message),
        },
        this.cards.hasPinFolder,
        () => this.transport.checkTransfer(),
      );
    }
  }

  private showConflicts() {
    this.show(
      'connected',
      uiText(
        'メモの競合が {0} 件あります。保存先の設定で確認してください。',
        '{0} note conflicts. Review them in storage settings.',
        String(this.memoConflicts.size),
      ),
    );
  }

  async chooseMemo(conflict: PendingMemoConflict, choice: 'local' | 'remote') {
    const current = this.memoConflicts.get(conflict.id);
    if (
      this.stopped ||
      this.busy ||
      this.changingConnection ||
      state.status !== 'connected' ||
      !current ||
      current.localUpdatedAt !== conflict.localUpdatedAt ||
      current.remoteUpdatedAt !== conflict.remoteUpdatedAt ||
      current.remoteYoutubeChannel !== conflict.remoteYoutubeChannel ||
      current.remotePageImage !== conflict.remotePageImage ||
      current.localMemo !== conflict.localMemo ||
      JSON.stringify(current.remoteNoteLinks) !== JSON.stringify(conflict.remoteNoteLinks) ||
      !sameDaily(current.remoteDaily, conflict.remoteDaily) ||
      current.remoteMemo !== conflict.remoteMemo
    ) {
      throw new UserError(
        uiText(
          'メモの状態が変わりました。もう一度確認してください。',
          'The notes changed. Review them again.',
        ),
      );
    }

    // 確定はまず端末内で行い、次の同期でクラウドの再変更を照合する。
    await resolveMemoConflict(current, choice);
    if (this.stopped || this.memoConflicts.get(current.id) !== current) return;
    this.memoConflicts.delete(current.id);
    if (!this.busy && !this.changingConnection) {
      if (this.memoConflicts.size) this.showConflicts();
      else this.show('connected');
      this.changed();
    }
  }

  private async saveSyncResult(articleStamp: string | undefined, changes: SyncChanges, posts: Favorite[]) {
    await this.account.afterSync(this.transport.rs!);

    // 空き容量不足で記録できなかった場合は、画面にも前回の成功日時を残す。
    const completedAt = new Date().toISOString();
    const summary = changes.summary(posts, completedAt);
    if (!(await commitSyncResult(completedAt, this.memoConflicts, articleStamp, summary))) return false;
    if (this.memoConflicts.size) {
      this.showConflicts();
      return true;
    }
    this.lastSynced = completedAt;
    this.summary = summary;
    this.show(
      'connected',
      uiText('管理画面を開いている間に同期します。', 'Sync runs while this library is open.'),
    );
    return true;
  }

  // 連続した編集は最後の変更から少し待って、まとめて送る。
  pinsChanged() {
    if (this.busy) this.pinsEdited = true;
    else this.changed();
  }

  changed() {
    if (
      this.transport.clearingCache ||
      this.changingConnection ||
      this.busy ||
      !this.account.credentials ||
      this.stopped
    )
      return;
    this.scheduleRetry(1500);
  }

  private scheduleRetry(delay: number) {
    clearTimeout(this.timer);
    // 比較中の選択を定期同期や別タブの編集で消さない。手動同期では改めて比較する。
    if (this.account.waitingForLogin || this.cards.pendingMigration) return;
    this.timer = setTimeout(() => {
      void this.retry().catch(() => {});
    }, delay);
  }

  async connect(provider: CloudProvider, address = '') {
    if (this.changingConnection)
      throw new UserError(
        uiText('接続の処理中です。完了するまでお待ちください。', 'Wait for the connection to finish.'),
      );

    this.stopFileTransfers();
    this.changingConnection = true;
    try {
      if (this.busy) await this.busy.catch(() => {});
      this.alive();

      if (
        this.account.credentials &&
        (this.account.credentials.provider !== provider ||
          (provider === 'remotestorage' && this.account.credentials.address !== address))
      )
        throw new UserError(
          uiText(
            '別の保存先に接続するには、先に現在の接続を解除してください。',
            'Disconnect the current storage before changing providers.',
          ),
        );

      this.show('connecting');
      clearTimeout(this.timer);

      const adapter = cloudAdapter(provider);
      // Web版は認証画面へ移動し、戻った後に initialize() で続きを行う。
      if (!extensionAvailable() && !this.account.device) {
        const target = await adapter.webTarget(address);
        this.alive();
        // 通信エラーからの再接続でも、認証中に別タブで解除した保存先を復活させない。
        const mode = this.account.loginMode;
        await beginWebLogin(target, mode);
        return;
      }

      const credentials = await this.account.authorize(provider, address);

      this.alive();
      await this.transport.prepareLibrary();
      await this.account.saveCredentials(credentials);

      await this.prepareCardCheck();
      await this.transport.attachCredentials();
      this.transport.attached = true;
      await this.synchronize('connection');
    } catch (error) {
      this.fail(error);
      throw error;
    } finally {
      this.changingConnection = false;
    }
  }

  async disconnect() {
    if (this.changingConnection)
      throw new UserError(
        uiText('接続の処理中です。完了するまでお待ちください。', 'Wait for the connection to finish.'),
      );

    this.stopFileTransfers();
    this.changingConnection = true;
    try {
      if (this.busy) await this.busy.catch(() => {});
      clearTimeout(this.timer);

      await this.account.disconnect();
      this.lastSynced = undefined;
      this.summary = undefined;
      this.lastFailure = undefined;
      this.cards.clear();
      this.transport.attached = false;

      if (this.transport.rs) await this.transport.clearCache();
      await markAllPending();
      this.show('local');
    } catch (error) {
      this.fail(error);
      throw error;
    } finally {
      this.changingConnection = false;
    }
  }

  // 画面を閉じても接続設定は残す。次に同期を担当するタブが同じ保存先を使う。
  async close() {
    this.cards.clear();
    this.stopFileTransfers();
    this.stopped = true;
    clearTimeout(this.timer);
    this.transport.rs?.stopSync();

    if (this.reconnecting) await this.reconnecting.catch(() => {});
    if (this.busy) await this.busy.catch(() => {});
    await this.transport.close();
  }
}

// 同じブラウザで管理画面を複数開いたときの、同期の担当決めと引き継ぎ。
function requestSyncOwnership(login?: WebLogin, device?: DeviceSession) {
  const generation = ++session;
  if (!device && !extensionAvailable() && !isWebApp()) {
    publish({ status: 'local' });
    return;
  }

  if (!navigator.locks) {
    publish({
      status: 'error',
      message: uiText(
        'この環境では同期を開始できません。HTTPSで開き、ブラウザを更新してください。',
        'To sync, open TrueFav over HTTPS and update your browser.',
      ),
    });
    return;
  }

  lockAbort = new AbortController();
  publish({ status: 'standby' });
  tabs = watchSyncTab((otherTab) => {
    if (generation === session && state.status === 'standby')
      publish({
        status: 'standby',
        otherTab,
        ...(login ? { loginPending: true } : {}),
      });
  });

  void navigator.locks
    .request(LOCK_NAME, { signal: lockAbort.signal }, async () => {
      // 待機中に画面が閉じた場合、古い接続を再開しない。
      if (generation !== session) return;

      const current = new SyncOwner(device);
      owner = current;
      tabs?.announce('connecting');
      if (state.otherTab) publish({ status: 'standby' });
      const untilReleased = new Promise<void>((resolve) => {
        releaseLock = resolve;
      });

      // この関数が終わるとロックが次のタブに渡る。
      // 初回同期の後も、画面が閉じるまで待ち、後片付けを終えてから返す。
      const unsubscribe = subscribe(() => current.changed());
      const stopBackground = device
        ? undefined
        : watchBackgroundSync(
            () => (current.stopped || current.changingConnection || current !== owner ? undefined : state),
            { flush: () => current.retry() },
          );
      const unsubscribePins = onPinsChanged((received) => {
        if (!received) current.pinsChanged();
      });
      await current.initialize(login, login ? 'connection' : 'startup');
      await untilReleased;

      unsubscribe();
      stopBackground?.();
      unsubscribePins();
      await current.close();
      if (owner === current) owner = undefined;
    })
    .catch((error) => {
      if (generation === session && (error as Error).name !== 'AbortError') {
        publish({ status: 'error', message: errorMessage(error) });
      }
    });
}

function releaseSyncOwnership() {
  ++session;
  tabs?.close();
  tabs = undefined;
  if (owner) {
    owner.reporter.stop();
    owner.stopFileTransfers();
    owner.stopped = true;
    owner.transport.rs?.stopSync();
  }

  // 待機中なら要求を取り消し、取得済みならロックの解放を知らせる。
  lockAbort?.abort();
  releaseLock?.();
  releaseLock = undefined;
}

export function startSync(
  onChange: (state: SyncState) => void,
  login?: WebLogin,
  device?: DeviceSession,
): () => void {
  listeners.add(onChange);
  onChange({ ...state });
  if (listeners.size === 1) requestSyncOwnership(login, device);

  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0) releaseSyncOwnership();
  };
}

export async function connectProvider(provider: CloudProvider, address = ''): Promise<void> {
  if (!owner?.account.device && !extensionAvailable() && !isWebApp())
    throw new UserError(
      uiText('Web版またはChrome拡張で接続してください。', 'Open the web app or Chrome extension to connect.'),
    );
  if (!owner)
    throw new UserError(
      uiText(
        '同期を担当する管理画面で接続してください。ほかの管理画面を閉じると、この画面が引き継ぎます。',
        'Connect in the tab handling sync or close other library tabs.',
      ),
    );

  const adapter = cloudAdapter(provider);
  if (!owner.account.device) assertCloudConfigured(provider);
  const current = owner;
  const granted =
    !extensionAvailable() || (await webext().permissions.request({ origins: [...adapter.origins] }));
  if (!granted)
    throw new UserError(uiText('保存先へのアクセス許可が必要です。', 'Storage permission required.'));

  // 許可を求める画面を開いている間に担当が変わっていないか再確認する。
  if (owner !== current || current.stopped)
    throw new UserError(
      uiText(
        '同期を担当する画面が変わりました。もう一度操作してください。',
        'The active sync tab changed. Try again.',
      ),
    );

  await current.connect(provider, address.trim());
}

export function cloudFileAccess() {
  return owner?.fileAccess();
}

export async function connectStorage(address: string): Promise<void> {
  return connectProvider('remotestorage', address);
}

export async function disconnectStorage(): Promise<void> {
  if (!owner)
    throw new UserError(
      uiText('同期を担当する管理画面で接続を解除してください。', 'Disconnect in the tab handling sync.'),
    );

  await owner.disconnect();
}

export function pendingMemoConflicts(): PendingMemoConflict[] {
  if (!owner || owner.stopped) return [];
  return Array.from(owner.memoConflicts.values(), (conflict) => ({
    ...conflict,
  }));
}

export async function choosePendingMemo(
  conflict: PendingMemoConflict,
  choice: 'local' | 'remote',
): Promise<void> {
  if (!owner)
    throw new UserError(uiText('同期を担当する管理画面で操作してください。', 'Use the tab handling sync.'));
  await owner.chooseMemo(conflict, choice);
}

// 画面からバックグラウンドへ引き継ぐとき、進行中の1回だけを待つ。
// 接続時の照合も対象にし、完了済みなら新たな通信は始めない。
export function currentSync(): Promise<void> | undefined {
  return owner?.busy;
}

export async function syncNow(): Promise<void> {
  if (!owner)
    throw new UserError(uiText('同期を担当する管理画面で操作してください。', 'Use the tab handling sync.'));
  await owner.retry();
}

// カードの内容やファイルの版はタブ間の状態通知に載せず、比較画面だけに渡す。
export function pendingMigration() {
  if (owner && !owner.stopped && state.status === 'error' && state.pendingMigrationCount)
    return owner.cards.pendingMigration;
}

export async function resolveMigration(
  review: MigrationReview,
  choices: ReadonlyMap<string, MigrationChoice>,
) {
  if (
    !owner ||
    owner.busy ||
    owner.changingConnection ||
    !owner.transport.attached ||
    review !== pendingMigration() ||
    owner.account.waitingForLogin
  )
    throw changedReview();
  await owner.synchronize(undefined, { review, choices: new Map(choices) });
}
