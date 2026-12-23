import RemoteStorage from 'remotestoragejs';
import type BaseClient from 'remotestoragejs/release/types/baseclient';
import { cloudAdapter } from '../integrations/cloud';
import { deadline, NETWORK_TIMEOUT } from '../integrations/cloud/adapter';
import { uiText } from './i18n';
import { type SyncAccount, expiredSession } from './sync-account';
import type { SyncReporter } from './sync-progress';
import type { Favorite } from './types';
import { UserError, userErrorMessage } from './user-error';
import { normalizePost } from './validation';

export const CYCLE_TIMEOUT = 90_000;

export function errorMessage(error: unknown): string {
  return userErrorMessage(
    error,
    uiText('同期できませんでした。接続状態を確認してください。', 'Sync failed. Check your connection.'),
  );
}

// rs.js のキャッシュと転送の寿命は担当タブに揃える。予約と転送完了は別の操作。
export class SyncTransport {
  rs?: RemoteStorage;
  private client?: BaseClient;

  attached = false;
  clearingCache = false;
  private lastError?: Error;
  private rejectRead?: (error: Error) => void;

  constructor(
    private readonly account: SyncAccount,
    private readonly alive: () => void,
    private readonly reporter: SyncReporter,
  ) {}

  get remote() {
    return this.rs!.remote;
  }

  get idle() {
    return !this.lastError && this.noTransferTasks();
  }

  // 期限前でも、保存先が認証を拒否したら残りの転送を止める。
  checkTransfer() {
    this.alive();
    if (this.account.invalid) throw expiredSession();
  }

  async prepareLibrary() {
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
      this.rs.on('wire-done', () => this.reporter.activity());
      this.rs.on('error', (error: unknown) => {
        if ((error as { name?: string })?.name === 'Unauthorized') this.account.invalid = true;
        this.lastError = this.account.invalid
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

  async clearCache() {
    const rs = this.rs!;
    rs.stopSync();
    this.clearingCache = true;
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
      this.clearingCache = false;
    }
  }

  async refreshCredentials() {
    const next = await this.account.refreshCredentials(this.alive);
    if (!next) return;
    const adapter = cloudAdapter(next.provider);
    if (this.attached && this.rs?.backend === next.provider && adapter.renew) {
      // 通信側の差し替えに失敗した場合は、次の再試行で接続の準備からやり直す。
      this.attached = false;
      await adapter.renew(this.rs, next);
      this.attached = true;
    }
  }

  async attachCredentials() {
    const account = this.account.credentials!;
    await cloudAdapter(account.provider).attach(this.rs!, account, () => {
      this.account.invalid = true;
    });
  }

  private noTransferTasks() {
    const sync = this.rs!.sync;
    return !sync.hasTasks() && !Object.keys(sync._running).length && !sync._finishedTasks.length;
  }

  async completedCycle(): Promise<void> {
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

  listRemoteFiles() {
    return this.readCached(
      () => this.client!.getListing('posts/', 0),
      uiText('保存先の一覧を取得できませんでした。', 'Couldn’t list remote files.'),
    );
  }

  readPostBatch(batch: string[]) {
    return this.readCached(
      () => Promise.all(batch.map((filename) => this.readRemotePost(filename))),
      uiText('保存先の投稿を取得できませんでした。', 'Couldn’t retrieve the remote post.'),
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

  async stagePosts(changed: Favorite[]) {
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
  }

  async close() {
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
