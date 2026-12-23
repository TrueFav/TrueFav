import { deadline } from '../integrations/cloud/adapter';
import { CardVersions } from './card-versions';
import { uiText } from './i18n';
import {
  listRecords,
  listPending,
  countPending,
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
  private cardVersions?: CardVersions;
  // メモの内容は同期を担当する画面だけで保持し、状態通知には件数だけを含める。
  readonly memoConflicts = new Map<string, PendingMemoConflict>();

  constructor(
    private readonly transport: SyncTransport,
    private readonly reporter: SyncReporter,
  ) {}

  async loadVersions(account: Credentials) {
    this.cardVersions = account.provider === 'remotestorage' ? undefined : await CardVersions.load(account);
  }

  async saveVersions(posts: Favorite[]) {
    await this.cardVersions?.save(posts);
  }

  clear() {
    this.cardVersions = undefined;
    this.memoConflicts.clear();
  }

  private async readRemote(): Promise<Map<string, Favorite>> {
    const listing = await this.transport.listRemoteFiles();
    const posts = new Map<string, Favorite>();
    if (!listing || typeof listing !== 'object') return posts;

    const files = Object.keys(listing).filter((name) => !name.endsWith('/'));
    const checked = this.cardVersions?.checkedCount ?? 0;
    const total = checked + files.length;
    this.reporter.report({ phase: 'checking', done: checked, total });
    for (let offset = 0; offset < files.length; offset += READ_BATCH_SIZE) {
      const batch = files.slice(offset, offset + READ_BATCH_SIZE);

      const loaded = await this.transport.readPostBatch(batch);
      for (const post of loaded) posts.set(post.id, post);
      this.reporter.report({ phase: 'checking', done: checked + offset + loaded.length, total });
    }

    return posts;
  }

  private async refreshRemotePosts(onUnverified?: (post: Favorite) => void) {
    await this.transport.completedCycle();
    const remote = await this.readRemote();
    const conflicts = new Map<string, PendingMemoConflict>();
    const unchanged = await unchangedRemoteIds(remote);
    this.cardVersions?.addChecked(remote);

    for (const post of remote.values()) {
      this.transport.checkTransfer();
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

  async reconcilePosts(): Promise<Favorite[]> {
    // 最初に最新の一覧を要求し、rs.js の転送完了後に実際の内容を読む。
    const unverified: Favorite[] = [];
    let unchanged: Favorite[] | undefined;
    this.reporter.report({ phase: 'checking', done: 0, total: 0 });
    const read = async () => {
      const files = await this.transport.listRemoteFiles();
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
        this.transport.checkTransfer();
        if (
          checked?.size === records.length &&
          this.transport.idle &&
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
            this.transport.remote,
            load,
            (received) => this.reporter.report({ phase: 'receiving', received }),
            (done, total) =>
              this.reporter.report(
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
          this.reporter.report({ phase: 'sending', total: changed.length });
          await this.transport.stagePosts(changed);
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
          this.reporter.report({ phase: 'verifying', done: ++done, total: pending.length });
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
    await this.cardVersions?.remember(this.transport.remote, post.id, result);
    await mergeRemote(confirmed, {
      onConflict: (conflict) => this.memoConflicts.set(post.id, conflict),
    });
    if (!this.memoConflicts.has(post.id) && samePost(confirmed, post)) {
      await markSynced(post.id, post.updatedAt);
    }
  }
}
