import { UserError, userErrorMessage } from './user-error';
import { watchSyncTab, type OtherTabStatus } from './sync-tabs';
import { SyncWatch } from './sync-watch';
import { webext } from './extension';
import { uiText } from './i18n';
import RemoteStorage from 'remotestoragejs';
import type BaseClient from 'remotestoragejs/release/types/baseclient';
import type { Favorite } from './types';
import {
  listRecords,
  listPending,
  countPending,
  markSynced,
  markAllPending,
  articleChangeStamp,
  commitSyncResult,
  CARD_VERSIONS_KEY,
  LAST_SYNC_KEY,
  rememberOutgoingMemos,
  mergeRemote,
  unchangedRemoteIds,
  resolveMemoConflict,
  type PendingMemoConflict,
  getMeta,
  setMeta,
  metaTransaction,
  subscribe,
} from './repository';
import { commitWrites } from './indexed-db';
import { normalizePost } from './validation';
import { syncArticles, type ArticleProgress } from './article-sync';
import { CardVersions } from './card-versions';
import { articleDigest } from './article-search';
import { canUploadOriginal, canReadOriginal, uploadOriginal, readOriginal } from './cloud-original';
import {
  assertCloudConfigured,
  CloudCheckUnavailable,
  CloudUnauthorized,
  sameCloudAccount,
  type CloudCredentials,
  type CloudProvider,
} from './cloud-auth';
import { beginWebLogin, driveWebLoginRequired, isWebApp, type Credentials, type WebLogin } from './web-auth';
import { cloudAdapter, isRegisteredProvider } from '../integrations/cloud';
import { deadline, NETWORK_TIMEOUT, requireAccount } from '../integrations/cloud/adapter';

export { parseAuthorizationResult } from './web-auth';
export type { PendingMemoConflict } from './repository';
export { parseStorageInfo, requireHttps } from '../integrations/cloud/remotestorage';

// 件数は現在の工程だけを示す。送信対象と、保存先で実際に確認した件数は区別する。
export type SyncProgress =
  | { phase: 'preparing' | 'checking' | 'verifying'; done: number; total: number }
  | { phase: 'receiving'; received: number }
  | { phase: 'sending'; total: number }
  | ({ phase: 'articles' } & ArticleProgress)
  | { phase: 'finishing' };

export interface SyncState {
  status: 'local' | 'connecting' | 'syncing' | 'connected' | 'error' | 'standby';
  // 担当タブの表示用。通常の定期同期・手動同期には付けない。
  fullCheck?: 'startup' | 'connection';
  progress?: SyncProgress;
  // 前面の同期担当タブでしばらく進捗を確認できない。通信失敗とは区別する。
  delayed?: boolean;
  otherTab?: OtherTabStatus;
  loginPending?: boolean;
  needsReconnect?: boolean;
  driveExpiresAt?: number;
  driveRejected?: boolean;
  address?: string;
  provider?: CloudProvider;
  message?: string;
  lastSynced?: string;
  pendingMemoCount?: number;
}

export const CREDENTIALS_KEY = 'truefav:sync-credentials';
export function articleAccount(account: Credentials) {
  const scope = [
    account.provider,
    account.address,
    account.provider === 'remotestorage' ? account.href : account.clientId,
  ];
  return articleDigest(JSON.stringify(scope), false);
}
export async function activeSyncAccount(sync: SyncState) {
  if (sync.status !== 'connected' || !sync.provider || !sync.lastSynced) return;
  const credentials = await getMeta<Credentials>(CREDENTIALS_KEY);
  if (credentials?.provider === sync.provider && credentials.address === sync.address)
    return articleAccount(credentials);
}
// 引き継ぎ画面では同期を起動しない。設定済みのサービス名だけを返す。
export async function savedSyncProvider() {
  const credentials = await getMeta<Credentials>(CREDENTIALS_KEY);
  return isRegisteredProvider(credentials?.provider) ? credentials.provider : undefined;
}

export const LOCK_NAME = 'truefav:remote-storage-owner';
const CYCLE_TIMEOUT = 90_000;

// stopSync() 後に rs.js が同時に処理するのは最大10件。余裕を持って6件ずつ読む。
const READ_BATCH_SIZE = 6;
const MAX_MERGE_ATTEMPTS = 3;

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

function extensionAvailable(): boolean {
  return typeof webext() !== 'undefined' && Boolean(webext().runtime?.id);
}

function errorMessage(error: unknown): string {
  return userErrorMessage(
    error,
    uiText('同期できませんでした。接続状態を確認してください。', 'Sync failed. Check your connection.'),
  );
}

// 再認証の結果を端末に保存する前に、未送信のカードを同じ相手に送れるか確かめる。
function requireSameStorage(current: Credentials | undefined, next: Credentials) {
  if (!current) return;
  if (current.provider === 'remotestorage' && next.provider === 'remotestorage') {
    // 同じアドレスでも、再接続時に保存先 URL が変わることがある。
    if (current.address === next.address && current.href === next.href) return;
  } else if (current.provider !== 'remotestorage' && next.provider === current.provider) {
    if (sameCloudAccount(current, next.address, next.accountId)) return;
    if (current.provider === 'googledrive' && !extensionAvailable())
      throw new UserError(
        uiText(
          '前回と同じGoogleアカウントを確認できませんでした。もう一度接続して、前回のアカウントを選んでください。',
          'Couldn’t verify the previous Google account. Connect again and choose the account you used before.',
        ),
      );
  }

  throw new UserError(
    uiText(
      '別の保存先に接続するには、先に現在の接続を解除してください。',
      'Disconnect the current storage before changing providers.',
    ),
  );
}

function samePost(remote: Favorite | undefined, local: Favorite): boolean {
  return !!remote && JSON.stringify(normalizePost(remote)) === JSON.stringify(normalizePost(local));
}

function expiredSession() {
  return new UserError(
    uiText(
      'ストレージの認証が切れました。もう一度接続してください。',
      'Session expired. Reconnect to storage.',
    ),
  );
}

function ongoingChanges() {
  return new UserError(
    uiText(
      '同期中に変更が続いています。少し待って再同期してください。',
      'Changes are still being made. Wait a moment and sync again.',
    ),
  );
}

// Web Locks で選ばれた一つの管理画面だけが、接続・同期・再試行を担当する。
class SyncOwner {
  credentials?: Credentials;
  rs?: RemoteStorage;
  client?: BaseClient;

  stopped = false;
  busy?: Promise<void>;
  private reconnecting?: Promise<void>;
  timer?: ReturnType<typeof setTimeout>;
  private suppress = false;
  changingConnection = false;

  private lastError?: Error;
  private rejectRead?: (error: Error) => void;
  private lastSynced?: string;
  private cardVersions?: CardVersions;
  private progressTimer?: ReturnType<typeof setTimeout>;
  private nextProgress?: SyncProgress;
  private readonly watch = new SyncWatch((delayed) => {
    if (!this.stopped && owner === this && state.status === 'syncing') publish({ ...state, delayed });
  });
  private authInvalid = false;
  private webReconnect?: 'resume' | 'choose';
  private attached = false;
  // メモの内容は同期を担当する画面だけで保持し、状態通知には件数だけを含める。
  readonly memoConflicts = new Map<string, PendingMemoConflict>();

  async initialize(login?: WebLogin, reason: NonNullable<SyncState['fullCheck']> = 'connection') {
    this.stopFileTransfers();
    this.changingConnection = true;
    try {
      this.credentials = await getMeta<Credentials>(CREDENTIALS_KEY);
      if (this.credentials) this.lastSynced = await getMeta<string>(LAST_SYNC_KEY);
      if (this.stopped) return;

      if (!this.credentials && !login) {
        this.show('local');
        return;
      }

      this.show('connecting');

      // Web版では認証画面から戻ったときに接続を再開する。
      if (login) {
        const next = await login(isRegisteredProvider, this.credentials?.provider);
        this.alive();
        // 認証中に配布版が変わった場合も、同梱されていない接続先の設定を書き込まない。
        cloudAdapter(next.provider);
        requireSameStorage(this.credentials, next);
        await this.saveCredentials(next);
      }

      if (!this.credentials) return;
      await this.refreshCredentials();
      await this.prepareLibrary();
      if (this.stopped) return;

      await this.attachCredentials();

      // 前のタブで送信確認まで終えたかは分からないので、手元の全件を照合する。
      await markAllPending();
      this.attached = true;
      await this.synchronize(reason);
    } catch (error) {
      this.fail(error, !!login);
      // 起動時はまだ定期同期が始まっていない。Chromeの非対話認証だけを再試行する。
      if (
        !login &&
        !this.stopped &&
        !this.reconnecting &&
        !this.attached &&
        this.credentials?.provider === 'googledrive' &&
        extensionAvailable() &&
        (error instanceof CloudCheckUnavailable || error instanceof CloudUnauthorized)
      )
        this.scheduleRetry(30_000);
    } finally {
      this.changingConnection = false;
    }
  }

  private show(
    status: SyncState['status'],
    message?: string,
    details: Pick<SyncState, 'driveRejected' | 'fullCheck'> = {},
  ) {
    this.clearProgress();
    if (!this.stopped && status === 'syncing') this.watch.start();
    // 期限は担当タブでの表示専用。タブ間通知には従来どおり状態だけを渡す。
    const expiresAt =
      this.credentials?.provider === 'googledrive' && !extensionAvailable()
        ? this.credentials.expiresAt
        : undefined;
    if (!this.stopped)
      publish({
        status,
        ...(status === 'error' && this.webReconnect ? { needsReconnect: true } : {}),
        ...(expiresAt && Number.isFinite(new Date(expiresAt).getTime()) ? { driveExpiresAt: expiresAt } : {}),
        ...details,
        address: this.credentials?.address,
        provider: this.credentials?.provider,
        lastSynced: this.lastSynced,
        pendingMemoCount: this.memoConflicts.size,
        message,
      });
  }

  clearProgress() {
    this.watch.stop();
    this.clearProgressTimer();
  }

  private clearProgressTimer() {
    clearTimeout(this.progressTimer);
    this.progressTimer = undefined;
    this.nextProgress = undefined;
  }

  // 進行中の件数は担当タブの表示専用。連続する取得のたびに画面を書き換えない。
  private progress(next: SyncProgress) {
    if (this.stopped || owner !== this || state.status !== 'syncing') return;
    this.watch.activity();
    if (state.progress?.phase !== next.phase) {
      this.clearProgressTimer();
      publish({ ...state, progress: next });
      return;
    }
    this.nextProgress = next;
    if (this.progressTimer) return;
    this.progressTimer = setTimeout(() => {
      const progress = this.nextProgress;
      this.clearProgressTimer();
      if (progress && !this.stopped && owner === this && state.status === 'syncing')
        publish({ ...state, progress });
    }, 250);
  }

  private fail(error: unknown, loginFailed = false) {
    this.rs?.stopSync();
    let driveRejected = false;
    // 再認証が必要な間は編集しても自動で画面遷移しない。認証に失敗した次は選択し直せる。
    if (
      this.credentials?.provider === 'googledrive' &&
      !extensionAvailable() &&
      driveWebLoginRequired(this.credentials.expiresAt, this.authInvalid)
    ) {
      clearTimeout(this.timer);
      this.webReconnect = loginFailed ? 'choose' : 'resume';
      driveRejected = this.authInvalid && !driveWebLoginRequired(this.credentials.expiresAt);
    }
    this.show(
      'error',
      driveRejected
        ? uiText(
            '認証期限の前にGoogle Driveがアクセスを拒否しました。',
            'Google Drive rejected access before the expected expiry.',
          )
        : errorMessage(error),
      driveRejected ? { driveRejected } : {},
    );
  }

  private alive() {
    if (this.stopped) throw new UserError(uiText('同期画面を閉じました。', 'Sync window closed.'));
  }

  // 期限前でも、保存先が認証を拒否したら残りの転送を止める。
  private checkTransfer() {
    this.alive();
    if (this.authInvalid) throw expiredSession();
  }

  // 接続先を切り替えたら、開いたままの画面から古い許可で送受信できないようにする。
  private files = new AbortController();

  stopFileTransfers() {
    this.files.abort();
    this.files = new AbortController();
  }

  fileAccess() {
    const target = this.credentials;
    if (
      !target ||
      target.provider === 'remotestorage' ||
      !canUploadOriginal(target.provider) ||
      !this.attached ||
      this.changingConnection ||
      this.stopped ||
      this.authInvalid ||
      state.status === 'error'
    )
      return;
    const connection = this.files.signal;
    const account = () => {
      this.checkTransfer();
      const current = this.credentials;
      if (
        connection.aborted ||
        owner !== this ||
        this.changingConnection ||
        !this.attached ||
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
        if (current.provider === 'googledrive' && !extensionAvailable()) {
          this.authInvalid = true;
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
        if (error instanceof CloudUnauthorized && !connection.aborted && this.credentials === current) {
          this.authInvalid = true;
          this.stopFileTransfers();
          this.fail(error);
        }
        throw error;
      }
    };

    // 利用者が選んだ操作だけに、同期で更新済みの資格情報を渡す。画面には渡さない。
    return {
      address: target.address,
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

  private async prepareLibrary() {
    this.alive();
    this.attached = false;

    if (!this.rs) {
      // TrueFav に記録した接続先を使うため、rs.js が前回の設定で再接続するのを防ぐ。
      for (const key of Object.keys(localStorage))
        if (key.startsWith('remotestorage:')) localStorage.removeItem(key);

      // beta.10 は ready 後にキャッシュの変更通知を遅れて再生する。
      // clearCache() で閉じたキャッシュにアクセスしないよう、不要なローカル通知を切る。
      this.rs = new RemoteStorage({
        logging: false,
        changeEvents: { local: false, window: false, remote: true, conflict: true },
      });
      this.rs.stopSync();

      // フォルダーの次ページや送信中の個別応答も進捗。処理名が同じでも待機を解除する。
      this.rs.on('wire-done', () => this.watch.activity());
      this.rs.on('error', (error: unknown) => {
        if ((error as { name?: string })?.name === 'Unauthorized') this.authInvalid = true;
        this.lastError = this.authInvalid
          ? expiredSession()
          : new UserError(
              uiText(
                'ストレージと通信できませんでした。通信状態を確認して再試行してください。',
                'Check your storage connection and try again.',
              ),
            );
        this.rejectRead?.(this.lastError);
      });
      await this.event('ready', NETWORK_TIMEOUT);
    }

    // キャッシュの消去中に前の接続先が再作成されないようにする。
    this.rs.setApiKeys({ googledrive: '', dropbox: '' });
    await this.clearCache();
    this.alive();

    this.rs.access.claim('truefav', 'rw');

    // 記事本文は別途、条件付きリクエストで転送する。キャッシュ対象はカードだけ。
    this.rs.caching.enable('/truefav/posts/');
    this.rs.setRequestTimeout(NETWORK_TIMEOUT);

    this.client = this.rs.scope('/truefav/');
    this.client.declareType('post', {
      type: 'object',
      required: ['id', 'updatedAt'],
      properties: { id: { type: 'string' }, updatedAt: { type: 'string' } },
    });
  }

  private event(name: string, timeout: number): Promise<void> {
    const rs = this.rs!;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        rs.removeEventListener(name, handler);
        reject(
          new UserError(
            uiText(
              '同期の準備が時間切れになりました。ほかの管理画面を閉じて再試行してください。',
              'Sync startup timed out. Close other library tabs and retry.',
            ),
          ),
        );
      }, timeout);

      const handler = () => {
        clearTimeout(timer);
        rs.removeEventListener(name, handler);
        resolve();
      };
      rs.on(name, handler);
    });
  }

  private async clearCache() {
    const rs = this.rs!;
    rs.stopSync();
    this.suppress = true;
    try {
      // stopSync() 後も進行中の通信は古い応答を rs.local に書く。
      // 失敗した要求が残る _tasks は待たず、応答の処理まで終わったことを確認する。
      const limit = performance.now() + CYCLE_TIMEOUT;
      while (Object.keys(rs.sync?._running ?? {}).length) {
        if (performance.now() >= limit)
          throw new UserError(
            uiText(
              '前の同期が終了していません。少し待ってから再試行してください。',
              'The previous sync is still running. Wait a moment and try again.',
            ),
          );
        await new Promise((resolve) => setTimeout(resolve, 20));
      }

      // rs.js beta.10 は localStorage 使用時にキー名の代わりに配列の添字を消す。
      // 古い送信を再開しないよう、TrueFav の転送用キャッシュだけ先に取り除く。
      for (const key of Object.keys(localStorage)) {
        if (/^remotestorage:cache:(nodes|changes):\/truefav\//.test(key)) localStorage.removeItem(key);
      }

      // disconnect() はすぐ戻るため、IndexedDB の消去完了をイベントで待つ。
      const disconnected = this.event('disconnected', NETWORK_TIMEOUT);
      rs.disconnect();
      await disconnected;
      await this.event('ready', NETWORK_TIMEOUT);
      rs.stopSync();
    } finally {
      this.suppress = false;
    }
  }

  // 端末への保存が確定してから、同期中の画面でも新しい認証情報に切り替える。
  // 容量不足で失敗したら、次の同期では以前の期限を基に再度更新する。
  private async saveCredentials(next: Credentials) {
    await setMeta(CREDENTIALS_KEY, next);
    this.credentials = next;
    this.authInvalid = false;
    this.webReconnect = undefined;
  }

  private async refreshCredentials() {
    const credentials = this.credentials;
    if (!credentials) return;

    const adapter = cloudAdapter(credentials.provider);
    assertCloudConfigured(credentials.provider);
    const invalid = this.authInvalid;
    const next = await adapter.refresh(credentials, {
      inExtension: extensionAvailable(),
      invalid,
    });
    this.alive();
    requireAccount(next, credentials.provider);
    requireSameStorage(credentials, next);
    // 認証の確認中に原本の転送が401になったら、同じトークンを有効に戻さない。
    if (!invalid && this.authInvalid && next.token === credentials.token) throw expiredSession();
    if (next === credentials) {
      this.authInvalid = false;
      return;
    }

    await this.saveCredentials(next);
    if (this.attached && this.rs?.backend === next.provider && adapter.renew) {
      // 通信側の差し替えに失敗した場合は、次の再試行で接続の準備からやり直す。
      this.attached = false;
      await adapter.renew(this.rs, next);
      this.attached = true;
    }
  }

  private async attachCredentials() {
    const account = this.credentials!;
    await cloudAdapter(account.provider).attach(this.rs!, account, () => {
      this.authInvalid = true;
    });
  }

  private noTransferTasks() {
    const sync = this.rs!.sync;
    return !sync.hasTasks() && !Object.keys(sync._running).length && !sync._finishedTasks.length;
  }

  private async completedCycle(): Promise<void> {
    const rs = this.rs!;
    this.lastError = undefined;

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      // 完了通知と時間切れが続けて届いても、後片付けは一度だけ行う。
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        rs.removeEventListener('sync-done', done);
        rs.stopSync();
        if (error) {
          // 失敗した転送やオフライン判定が rs.js に残る。再試行では古い送信を
          // 続行せず、キャッシュを作り直して保存先と端末の最新版を照合する。
          this.attached = false;
          reject(error);
        } else resolve();
      };

      const done = (result: unknown) =>
        finish(
          (result as { completed?: boolean })?.completed
            ? undefined
            : (this.lastError ??
                new UserError(
                  uiText(
                    '同期が完了しませんでした。通信状態を確認して再試行してください。',
                    'Sync incomplete. Check your connection and try again.',
                  ),
                )),
        );

      const timer = setTimeout(
        () =>
          finish(
            this.lastError ??
              new UserError(
                uiText(
                  '同期が時間切れになりました。データはこの端末に残っています。',
                  'Sync timed out. Your data is still on this device.',
                ),
              ),
          ),
        CYCLE_TIMEOUT,
      );

      rs.on('sync-done', done);
      // startSync() の完了時点では転送が予約されただけ。実際の完了は sync-done で判断する。
      Promise.resolve(rs.startSync())
        .then(() => {
          // beta.10 は処理がないと sync-done を送らない。待機中・実行中・完了済みが
          // すべて空のときだけ、イベントを待たずに終了する。
          if (this.noTransferTasks()) finish();
        })
        .catch((error) => finish(new UserError(errorMessage(error))));
    });
    this.checkTransfer();
  }

  // rs.js beta.10 は通信に失敗すると error を通知するが、キャッシュ経由の
  // 読み込みは未完了のまま残す。一覧または一度に読むカード全体の待機をここで終える。
  private async readCached<T>(read: () => Promise<T>, timeoutMessage: string): Promise<T> {
    this.checkTransfer();
    try {
      const result = new Promise<T>((resolve, reject) => {
        this.rejectRead = reject;
        read().then(resolve, reject);
      });
      return await deadline(result, CYCLE_TIMEOUT, timeoutMessage);
    } catch (error) {
      // 失敗した要求が rs.js のキューに残るので、次回はキャッシュを作り直す。
      this.attached = false;
      throw error;
    } finally {
      this.rejectRead = undefined;
    }
  }

  private listRemoteFiles() {
    return this.readCached(
      () => this.client!.getListing('posts/', 0),
      uiText('保存先の一覧を取得できませんでした。', 'Couldn’t list remote files.'),
    );
  }

  private async readRemotePost(filename: string): Promise<Favorite> {
    if (!/^(?:\d{1,30}|web-[a-f0-9]{64})\.json$/.test(filename)) {
      throw new UserError(
        uiText('保存先のカードを確認できませんでした。', 'Couldn’t verify the saved card.'),
      );
    }

    const value = await this.client!.getObject('posts/' + filename, 0);
    const post = normalizePost(value);
    if (filename !== `${post.id}.json`) {
      throw new UserError(
        uiText('保存先のカードを確認できませんでした。', 'Couldn’t verify the saved card.'),
      );
    }

    return post;
  }

  private async readRemote(): Promise<Map<string, Favorite>> {
    const listing = await this.listRemoteFiles();
    const posts = new Map<string, Favorite>();
    if (!listing || typeof listing !== 'object') return posts;

    const files = Object.keys(listing).filter((name) => !name.endsWith('/'));
    const checked = this.cardVersions?.checkedCount ?? 0;
    const total = checked + files.length;
    this.progress({ phase: 'checking', done: checked, total });
    for (let offset = 0; offset < files.length; offset += READ_BATCH_SIZE) {
      const batch = files.slice(offset, offset + READ_BATCH_SIZE);
      const loaded = await this.readCached(
        () => Promise.all(batch.map((filename) => this.readRemotePost(filename))),
        uiText('保存先の投稿を取得できませんでした。', 'Couldn’t retrieve the remote post.'),
      );
      for (const post of loaded) posts.set(post.id, post);
      this.progress({ phase: 'checking', done: checked + offset + loaded.length, total });
    }

    return posts;
  }

  private async refreshRemotePosts(onUnverified?: (post: Favorite) => void) {
    await this.completedCycle();
    const remote = await this.readRemote();
    const conflicts = new Map<string, PendingMemoConflict>();
    const unchanged = await unchangedRemoteIds(remote);
    this.cardVersions?.addChecked(remote);

    for (const post of remote.values()) {
      this.checkTransfer();
      if (unchanged.has(post.id) || this.cardVersions?.isChecked(post.id)) continue;
      await mergeRemote(post, {
        onUnverified,
        onConflict: (conflict) => conflicts.set(post.id, conflict),
      });
    }

    // 全件の読み取りが終わるまで、前回の比較結果を途中で消さない。
    this.memoConflicts.clear();
    for (const [id, conflict] of conflicts) this.memoConflicts.set(id, conflict);
    return remote;
  }

  async retry() {
    // 再接続中に手動同期が重なっても、同じキャッシュを二度消去しない。
    if (this.reconnecting) return this.reconnecting;
    if (this.changingConnection)
      throw new UserError(
        uiText('接続の処理中です。完了するまでお待ちください。', 'Wait for the connection to finish.'),
      );
    if (!this.credentials || this.stopped) return;
    if (this.busy) return this.busy;
    if (this.webReconnect) throw expiredSession();
    if (this.attached) return this.synchronize();

    // オフラインでの起動や読み込み失敗の後は、接続先の準備からやり直す。
    clearTimeout(this.timer);
    this.reconnecting = this.initialize()
      .then(() => {
        if (state.status === 'error') throw new UserError(state.message);
      })
      .finally(() => {
        this.reconnecting = undefined;
        // 接続準備で失敗して同期処理に進めなかった場合も、自動再試行を続ける。
        if (!this.attached && !this.stopped && this.credentials) this.scheduleRetry(30_000);
      });
    return this.reconnecting;
  }

  // 手動同期と定期同期が重なったら、進行中の処理の結果を両方に返す。
  synchronize(fullCheck?: SyncState['fullCheck']): Promise<void> {
    if (this.busy) return this.busy;
    if (!this.credentials || !this.rs || !this.attached || this.stopped) return Promise.resolve();

    clearTimeout(this.timer);
    this.busy = this.runSync(fullCheck)
      .catch((error) => {
        this.fail(error);
        throw error;
      })
      .finally(() => {
        this.busy = undefined;
        if (!this.stopped && this.credentials) this.scheduleRetry(30_000);
      });

    return this.busy;
  }

  // 同期の全体の流れ。カードと本文の両方が揃ってから最終同期日時を更新する。
  private async runSync(fullCheck?: SyncState['fullCheck']) {
    this.show('syncing', undefined, fullCheck ? { fullCheck } : {});
    // 本文の転送中にカードや本文が編集されたときも、今回の同期内で照合し直す。
    for (let attempt = 0; attempt < MAX_MERGE_ATTEMPTS; attempt++) {
      this.alive();
      await this.refreshCredentials();
      if (!attempt && fullCheck) {
        const account = this.credentials!;
        this.cardVersions =
          account.provider === 'remotestorage' ? undefined : await CardVersions.load(account);
      }
      const posts = await this.reconcilePosts();
      const articleStamp = await articleChangeStamp();
      await this.syncArticleBodies(posts);
      this.checkTransfer();
      this.progress({ phase: 'finishing' });
      if (await this.saveSyncResult(articleStamp, posts)) return;
    }
    throw ongoingChanges();
  }

  private async reconcilePosts(): Promise<Favorite[]> {
    // 最初に最新の一覧を要求し、rs.js の転送完了後に実際の内容を読む。
    const unverified: Favorite[] = [];
    let unchanged: Favorite[] | undefined;
    this.progress({ phase: 'checking', done: 0, total: 0 });
    const read = async () => {
      const files = await this.listRemoteFiles();
      // 全件を今回の一覧で確認できたときだけ、rs.js が再度一覧を取得する
      // 転送処理を省く。未確認の送信や競合、取得中の編集があれば通常どおり照合する。
      const versions = this.cardVersions;
      if (
        versions?.checkedCount &&
        files &&
        typeof files === 'object' &&
        !Array.isArray(files) &&
        !Object.keys(files).length &&
        !this.memoConflicts.size &&
        !unverified.length
      ) {
        const records = await listRecords();
        const checked = versions.checkedListing;
        this.checkTransfer();
        if (
          checked?.size === records.length &&
          !this.lastError &&
          this.noTransferTasks() &&
          records.every((post) => samePost(checked.get(post.id), post))
        ) {
          const posts = new Map<string, Favorite>();
          versions.addChecked(posts);
          unchanged = records;
          return posts;
        }
      }
      return this.refreshRemotePosts((post) => unverified.push(post));
    };
    const withVersions = (load: () => Promise<Map<string, Favorite>>) =>
      this.cardVersions
        ? this.cardVersions.read(
            this.rs!.remote,
            load,
            (received) => this.progress({ phase: 'receiving', received }),
            (done, total) =>
              this.progress(
                done < total ? { phase: 'preparing', done, total } : { phase: 'checking', done: 0, total: 0 },
              ),
          )
        : load();
    let remote = await withVersions(read);
    // 照合した版だけを確認待ちから外した後にも、別タブでの編集を見落とさない。
    if (unchanged && !(await countPending())) return unchanged;

    // 応答を失った後に追記し、再送時にも切断する場合がある。前回送った版を
    // 保存先から直接確認してから、今回送る内容を決める。
    await this.verifyPendingPosts(unverified, remote);
    const available = (post: Favorite) => !this.memoConflicts.has(post.id);

    for (let attempt = 0; attempt < MAX_MERGE_ATTEMPTS; attempt++) {
      // 競合時に rs.js が保存先の版を選んでも、端末にある新しい版を取りこぼさない。
      const records = await listRecords();
      // 競合中のカードは送信も送信完了の記録も行わない。ほかのカードは継続する。
      const changed = records.filter((post) => available(post) && !samePost(remote.get(post.id), post));
      const pending = (await listPending()).filter(available);

      if (changed.length) {
        if (this.cardVersions?.needsRead(changed)) {
          unverified.length = 0;
          remote = await withVersions(read);
          await this.verifyPendingPosts(unverified, remote);
          continue;
        }
        await rememberOutgoingMemos(changed);
        // ローカル照合は送信の予約より先に済ませる。予約から完了通知の監視までの間に
        // 照合を挟むと、送信が先に失敗したときの通知を取りこぼす。
        remote = await withVersions(async () => {
          this.progress({ phase: 'sending', total: changed.length });
          try {
            for (const post of changed) {
              this.checkTransfer();
              await this.client!.storeObject('post', `posts/${post.id}.json`, post);
            }
          } catch (error) {
            // 途中まで登録された送信待ちのカードも、復旧時に端末から読み直す。
            this.attached = false;
            throw error;
          }
          return this.refreshRemotePosts();
        });
      }

      // 送信した直後の再編集を見落とさないよう、送信前に控えた版を確認する。
      await this.verifyPendingPosts(pending.filter(available), remote);

      // 転送中の編集や他端末の更新を含めて再判定する。
      const current = (await listRecords()).filter(available);
      if (current.every((post) => samePost(remote.get(post.id), post))) return current;
    }

    throw ongoingChanges();
  }

  private async verifyPendingPosts(candidates: Favorite[], remote: Map<string, Favorite>) {
    // 端末とキャッシュの版が揃ってから保存先に問い合わせる。再試行待ちのカードは数えない。
    const pending = candidates.filter((post) => samePost(remote.get(post.id), post));
    let done = 0;
    if (pending.length) this.progress({ phase: 'verifying', done, total: pending.length });
    for (let offset = 0; offset < pending.length; offset += READ_BATCH_SIZE) {
      this.checkTransfer();
      const batch = pending.slice(offset, offset + READ_BATCH_SIZE);

      // 1件失敗しても、同時に確認中のカードはまだ端末側を書き換える場合がある。
      // 全件の処理を終えてからエラーを返し、再同期や接続解除と重ならないようにする。
      const results = await Promise.allSettled(
        batch.map(async (post) => {
          await this.verifyUpload(post, remote);
          // 同時に確認している他のファイルがまだ応答しなくても、済んだ分は表示できる。
          this.progress({ phase: 'verifying', done: ++done, total: pending.length });
        }),
      );
      const failure = results.find((result) => result.status === 'rejected');
      if (failure) throw failure.reason;
    }
  }

  private async verifyUpload(post: Favorite, remote: Map<string, Favorite>) {
    // rs.js のキャッシュだけでは送信成功と判断できない。保存先から直接読み直す。
    const result = await deadline(
      this.rs!.remote.get(`/truefav/posts/${post.id}.json`),
      CYCLE_TIMEOUT,
      uiText(
        '投稿の同期確認が時間切れになりました。データは端末に残っています。',
        'Sync verification timed out. Local data is safe.',
      ),
    );
    this.checkTransfer();
    if (result.statusCode !== 200) {
      throw new UserError(
        uiText(
          '保存先で投稿を確認できませんでした。データはこの端末に残っています。',
          'Couldn’t verify the remote post. Local data is safe.',
        ),
      );
    }

    const confirmed = normalizePost(typeof result.body === 'string' ? JSON.parse(result.body) : result.body);
    if (confirmed.id !== post.id)
      throw new UserError(
        uiText('保存先のカードを確認できませんでした。', 'Couldn’t verify the saved card.'),
      );

    remote.set(post.id, confirmed);
    await this.cardVersions?.remember(this.rs!.remote, post.id, result);
    await mergeRemote(confirmed, {
      onConflict: (conflict) => this.memoConflicts.set(post.id, conflict),
    });
    if (!this.memoConflicts.has(post.id) && samePost(confirmed, post)) {
      await markSynced(post.id, post.updatedAt);
    }
  }

  private async syncArticleBodies(posts: Favorite[]) {
    // 保存先が変わったら、前の保存先で確認した記事の版を使い回さない。
    const account = this.credentials!;

    const storage = this.rs!.remote;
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
      () => this.checkTransfer(),
      (details) => this.progress({ phase: 'articles', ...details }),
    );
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

  private async saveSyncResult(articleStamp: string | undefined, posts: Favorite[]) {
    const account = this.credentials!;
    const next = cloudAdapter(account.provider).afterSync?.(this.rs!, account);
    if (next && next !== account) {
      requireAccount(next, account.provider);
      requireSameStorage(account, next);
      await this.saveCredentials(next);
    }

    // 空き容量不足で記録できなかった場合は、画面にも前回の成功日時を残す。
    const completedAt = new Date().toISOString();
    if (!(await commitSyncResult(completedAt, this.memoConflicts, articleStamp))) return false;
    if (this.memoConflicts.size) {
      this.showConflicts();
      return true;
    }
    this.lastSynced = completedAt;
    await this.cardVersions?.save(posts);
    this.show(
      'connected',
      uiText('管理画面を開いている間に同期します。', 'Sync runs while this library is open.'),
    );
    return true;
  }

  // 連続した編集は最後の変更から少し待って、まとめて送る。
  changed() {
    if (this.suppress || this.changingConnection || this.busy || !this.credentials || this.stopped) return;
    this.scheduleRetry(1500);
  }

  private scheduleRetry(delay: number) {
    clearTimeout(this.timer);
    if (this.webReconnect) return;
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
        this.credentials &&
        (this.credentials.provider !== provider ||
          (provider === 'remotestorage' && this.credentials.address !== address))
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
      if (!extensionAvailable()) {
        const target = await adapter.webTarget(address);
        this.alive();
        // 通信エラーからの再接続でも、認証中に別タブで解除した保存先を復活させない。
        const mode =
          this.credentials?.provider === 'googledrive' ? (this.webReconnect ?? 'choose') : undefined;
        await beginWebLogin(target, mode);
        return;
      }

      const credentials = await adapter.authorize(address);
      requireAccount(credentials, provider);
      requireSameStorage(this.credentials, credentials);

      this.alive();
      await this.prepareLibrary();
      await this.saveCredentials(credentials);

      await markAllPending();
      await this.attachCredentials();
      this.attached = true;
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

      // キャッシュの消去に失敗しても次回起動時に再接続しないよう、先に認証情報を消す。
      const tx = await metaTransaction();
      await commitWrites(tx, () => {
        tx.objectStore('meta').put(null, CREDENTIALS_KEY);
        tx.objectStore('meta').delete(LAST_SYNC_KEY);
        tx.objectStore('meta').delete(CARD_VERSIONS_KEY);
      });
      this.lastSynced = undefined;
      this.cardVersions = undefined;
      this.credentials = undefined;
      this.webReconnect = undefined;
      this.authInvalid = false;
      this.memoConflicts.clear();
      this.attached = false;

      if (this.rs) await this.clearCache();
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
    this.memoConflicts.clear();
    this.stopFileTransfers();
    this.stopped = true;
    clearTimeout(this.timer);
    this.rs?.stopSync();

    if (this.reconnecting) await this.reconnecting.catch(() => {});
    if (this.busy) await this.busy.catch(() => {});
    const rs = this.rs;
    if (!rs) return;

    // disconnect() のあとに rs.js は空の IndexedDB を開き直す。
    // 担当を手放すときはこの接続も閉じ、次の担当がキャッシュを消せるようにする。
    const closeCache = () => {
      const local = rs.local as { closeDB?: () => void } | undefined;
      local?.closeDB?.();
    };

    try {
      await this.clearCache();
    } catch {
      // 時間切れのあとで初期化が完了した場合も、その時点の接続を閉じる。
      rs.on('ready', closeCache);
    }
    closeCache();
  }
}

// 同じブラウザで管理画面を複数開いたときの、同期の担当決めと引き継ぎ。
function requestSyncOwnership(login?: WebLogin) {
  const generation = ++session;
  if (!extensionAvailable() && !isWebApp()) {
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
      publish({ status: 'standby', otherTab, ...(login ? { loginPending: true } : {}) });
  });

  void navigator.locks
    .request(LOCK_NAME, { signal: lockAbort.signal }, async () => {
      // 待機中に画面が閉じた場合、古い接続を再開しない。
      if (generation !== session) return;

      const current = new SyncOwner();
      owner = current;
      tabs?.announce('connecting');
      if (state.otherTab) publish({ status: 'standby' });
      const untilReleased = new Promise<void>((resolve) => {
        releaseLock = resolve;
      });

      // この関数が終わるとロックが次のタブに渡る。
      // 初回同期の後も、画面が閉じるまで待ち、後片付けを終えてから返す。
      const unsubscribe = subscribe(() => current.changed());
      await current.initialize(login, login ? 'connection' : 'startup');
      await untilReleased;

      unsubscribe();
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
    owner.clearProgress();
    owner.stopFileTransfers();
    owner.stopped = true;
    owner.rs?.stopSync();
  }

  // 待機中なら要求を取り消し、取得済みならロックの解放を知らせる。
  lockAbort?.abort();
  releaseLock?.();
  releaseLock = undefined;
}

export function startSync(onChange: (state: SyncState) => void, login?: WebLogin): () => void {
  listeners.add(onChange);
  onChange({ ...state });
  if (listeners.size === 1) requestSyncOwnership(login);

  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0) releaseSyncOwnership();
  };
}

export async function connectProvider(provider: CloudProvider, address = ''): Promise<void> {
  if (!extensionAvailable() && !isWebApp())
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
  assertCloudConfigured(provider);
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
  return Array.from(owner.memoConflicts.values(), (conflict) => ({ ...conflict }));
}

export async function choosePendingMemo(
  conflict: PendingMemoConflict,
  choice: 'local' | 'remote',
): Promise<void> {
  if (!owner)
    throw new UserError(uiText('同期を担当する管理画面で操作してください。', 'Use the tab handling sync.'));
  await owner.chooseMemo(conflict, choice);
}

export async function syncNow(): Promise<void> {
  if (!owner)
    throw new UserError(uiText('同期を担当する管理画面で操作してください。', 'Use the tab handling sync.'));
  await owner.retry();
}
