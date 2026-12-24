import { deadline } from '../integrations/cloud/adapter';
import { CardVersions } from './card-versions';
import { uiText } from './i18n';
import { changedReview, type MigrationApproval, type MigrationReview } from './migration-review';
import type { SyncChanges } from './sync-changes';
import { checkPack } from './packed-format';
import { syncPackedCards } from './packed-sync';
import { ListingChanged, PackTransfer } from './packed-transfer';
import {
  listRecords,
  listPending,
  markSynced,
  rememberOutgoingMemos,
  mergeRemote,
  unchangedRemoteIds,
  type PendingMemoConflict,
} from './repository';
import type { SyncReporter } from './sync-progress';
import { CYCLE_TIMEOUT, type SyncTransport } from './sync-transport';
import type { Favorite } from './types';
import { UserError } from './user-error';
import { normalizePost } from './validation';
import type { Credentials } from './web-auth';

// stopSync() 後に rs.js が同時に処理するのは最大10件。余裕を持って6件ずつ読む。
const READ_BATCH_SIZE = 6;
export const MAX_MERGE_ATTEMPTS = 3;

function samePost(remote: Favorite | undefined, local: Favorite): boolean {
  return !!remote && JSON.stringify(normalizePost(remote)) === JSON.stringify(normalizePost(local));
}

export function ongoingChanges() {
  return new UserError(
    uiText(
      '同期中に変更が続いています。少し待って再同期してください。',
      'Changes are still being made. Wait a moment and sync again.',
    ),
  );
}

// カードの版を照合し、送信候補と競合を判定する。送信済みの確定は保存先での再確認後。
export class SyncCards {
  hasPinFolder = false;
  private cardVersions?: CardVersions;
  private provider?: Credentials['provider'];
  // メモの内容は同期を担当する画面だけで保持し、状態通知には件数だけを含める。
  readonly memoConflicts = new Map<string, PendingMemoConflict>();
  pendingMigration?: MigrationReview;

  constructor(
    private readonly transport: SyncTransport,
    private readonly reporter: SyncReporter,
  ) {}

  async loadVersions(account: Credentials) {
    this.provider = account.provider;
    this.cardVersions = account.provider === 'remotestorage' ? undefined : await CardVersions.load(account);
    return !!this.cardVersions;
  }

  clear() {
    this.hasPinFolder = false;
    this.provider = undefined;
    this.cardVersions = undefined;
    this.memoConflicts.clear();
    this.pendingMigration = undefined;
  }

  private async readRemote(): Promise<Map<string, Favorite>> {
    const listing = await this.transport.listRemoteFiles();
    const posts = new Map<string, Favorite>();
    if (!listing || typeof listing !== 'object') return posts;

    const files = Object.keys(listing).filter((name) => !name.endsWith('/'));
    const total = files.length;
    this.reporter.report({ phase: 'checking', done: 0, total });
    for (let offset = 0; offset < files.length; offset += READ_BATCH_SIZE) {
      const batch = files.slice(offset, offset + READ_BATCH_SIZE);

      const loaded = await this.transport.readPostBatch(batch);
      for (const post of loaded) posts.set(post.id, post);
      this.reporter.report({
        phase: 'checking',
        done: offset + loaded.length,
        total,
      });
    }

    return posts;
  }

  private async refreshRemotePosts(changes?: SyncChanges, onUnverified?: (post: Favorite) => void) {
    await this.transport.completedCycle();
    const remote = await this.readRemote();
    const conflicts = new Map<string, PendingMemoConflict>();
    const unchanged = await unchangedRemoteIds(remote);

    for (const post of remote.values()) {
      this.transport.checkTransfer();
      if (unchanged.has(post.id)) continue;
      const applied = await mergeRemote(post, {
        onUnverified,
        onConflict: (conflict) => conflicts.set(post.id, conflict),
      });
      if (applied) changes?.received([post.id]);
    }

    // 全件の読み取りが終わるまで、前回の比較結果を途中で消さない。
    this.memoConflicts.clear();
    for (const [id, conflict] of conflicts) this.memoConflicts.set(id, conflict);
    return remote;
  }

  async reconcilePosts(changes?: SyncChanges, approval?: MigrationApproval): Promise<Favorite[]> {
    if (approval && this.pendingMigration !== approval.review) throw changedReview();
    this.pendingMigration = undefined;
    const versions = this.cardVersions;
    if (this.provider !== 'googledrive' && this.provider !== 'dropbox') {
      if (approval) throw changedReview();
      return this.reconcileIndividual(changes);
    }
    // 照合記録を読み出せないときも旧形式で書き込まない。
    checkPack(versions);
    const check = () => this.transport.checkTransfer();
    const store = new PackTransfer(this.transport.remote, this.provider === 'googledrive', check);
    for (let i = 0; i < MAX_MERGE_ATTEMPTS; i++) {
      check();
      this.reporter.report({ phase: 'checking', done: 0, total: 0 });
      try {
        const records = await syncPackedCards({
          store,
          versions,
          conflicts: this.memoConflicts,
          approval,
          changes,
          onReview: (review) => {
            this.pendingMigration = review;
          },
          onMigrationComplete: () => {
            // 移行後に端末側の編集で再照合するとき、新たな競合へ選択を引き継がない。
            approval = undefined;
          },
          check,
          report: (details) => this.reporter.report(details),
        });
        this.hasPinFolder = store.hasPinFolder;
        return records;
      } catch (error) {
        if (!(error instanceof ListingChanged)) throw error;
      }
    }
    throw ongoingChanges();
  }

  private async reconcileIndividual(changes?: SyncChanges): Promise<Favorite[]> {
    // 最初に最新の一覧を要求し、rs.js の転送完了後に実際の内容を読む。
    const unverified: Favorite[] = [];
    this.reporter.report({ phase: 'checking', done: 0, total: 0 });
    await this.transport.listRemoteFiles();
    let remote = await this.refreshRemotePosts(changes, (post) => unverified.push(post));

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
        await rememberOutgoingMemos(changed);
        // ローカル照合は送信の予約より先に済ませる。予約から完了通知の監視までの間に
        // 照合を挟むと、送信が先に失敗したときの通知を取りこぼす。
        this.reporter.report({ phase: 'sending', total: changed.length });
        await this.transport.stagePosts(changed);
        remote = await this.refreshRemotePosts(changes);
        changes?.sent(changed.filter((post) => samePost(remote.get(post.id), post)).map((post) => post.id));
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
    if (pending.length) this.reporter.report({ phase: 'verifying', done, total: pending.length });
    for (let offset = 0; offset < pending.length; offset += READ_BATCH_SIZE) {
      this.transport.checkTransfer();
      const batch = pending.slice(offset, offset + READ_BATCH_SIZE);

      // 1件失敗しても、同時に確認中のカードはまだ端末側を書き換える場合がある。
      // 全件の処理を終えてからエラーを返し、再同期や接続解除と重ならないようにする。
      const results = await Promise.allSettled(
        batch.map(async (post) => {
          await this.verifyUpload(post, remote);
          // 同時に確認している他のファイルがまだ応答しなくても、済んだ分は表示できる。
          this.reporter.report({
            phase: 'verifying',
            done: ++done,
            total: pending.length,
          });
        }),
      );
      const failure = results.find((result) => result.status === 'rejected');
      if (failure) throw failure.reason;
    }
  }

  private async verifyUpload(post: Favorite, remote: Map<string, Favorite>) {
    // rs.js のキャッシュだけでは送信成功と判断できない。保存先から直接読み直す。
    const result = await deadline(
      this.transport.remote.get(`/truefav/posts/${post.id}.json`),
      CYCLE_TIMEOUT,
      uiText(
        '投稿の同期確認が時間切れになりました。データは端末に残っています。',
        'Sync verification timed out. Local data is safe.',
      ),
    );
    this.transport.checkTransfer();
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
    await mergeRemote(confirmed, {
      onConflict: (conflict) => this.memoConflicts.set(post.id, conflict),
    });
    if (!this.memoConflicts.has(post.id) && samePost(confirmed, post)) {
      await markSynced(post.id, post.updatedAt);
    }
  }
}
