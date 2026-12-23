import type { Remote, RemoteResponse } from 'remotestoragejs/release/types/remote';
import type { CloudCredentials } from './cloud-auth';
import { uiText } from './i18n';
import { UserError } from './user-error';
import { drivePostIds, useListedDriveId } from './drive-pagination';
import { prepareDropboxCursor } from './dropbox-compat';
import {
  CARD_VERSIONS_KEY,
  batchRechecks,
  finishRechecks,
  getMeta,
  readRecheck,
  setMeta,
  validatedRecord,
} from './repository';
import { normalizePost } from './validation';
import type { Favorite } from './types';
import { matches, packName, type FileStamp } from './packed-format';
import { ListingChanged } from './packed-transfer';

const folder = '/truefav/posts/';
const BATCH_THRESHOLD = 512;
// 位置の取得にも1回の通信が必要なため、少量の一覧には使わない。
const DROPBOX_CURSOR_THRESHOLD = 2_000;
const card = /^\/truefav\/posts\/(\d{1,30}|web-[a-f0-9]{64})\.json$/;
type Receipt = { revision: string; file?: string; digest: string };
type Snapshot = { account: string; rows: [string, Receipt][]; groups?: [string, Receipt][] };

async function digest(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
}

// あくまで端末内の読み込み最適化。照合記録がない、読めない、または壊れている場合は実体を取得する。
export class CardVersions {
  grouped = false;
  readonly groups = new Map<string, Receipt>();
  private changed = false;
  private readonly rows = new Map<string, Receipt>();
  private readonly previous = new Map<string, Receipt>();
  private readonly reused = new Map<string, string>();
  private listing?: Record<string, { ETag?: string }>;
  private batch = false;
  private dropboxMatched = false;
  private readonly checked = new Map<string, Favorite>();

  private constructor(
    private readonly account: string,
    private readonly drive: boolean,
  ) {}

  static async load(credentials: CloudCredentials) {
    try {
      const { provider, address, accountId, clientId } = credentials;
      const account = await digest([provider, clientId, address, accountId ?? null]);
      const versions = new CardVersions(account, provider === 'googledrive');
      const snapshot = await getMeta<Snapshot>(CARD_VERSIONS_KEY);
      if (snapshot?.account === account && Array.isArray(snapshot.rows)) {
        if (Array.isArray(snapshot.groups)) {
          for (const row of snapshot.groups) {
            if (Array.isArray(row) && packName.test(row[0]) && typeof row[1]?.digest === 'string')
              versions.groups.set(row[0], row[1]);
          }
          versions.grouped = versions.groups.size > 0;
        }
        for (const row of snapshot.rows) {
          if (!Array.isArray(row) || typeof row[0] !== 'string') continue;
          const receipt = row[1];
          if (
            typeof receipt?.revision === 'string' &&
            receipt.revision &&
            /^[a-f0-9]{64}$/.test(receipt.digest)
          )
            versions.previous.set(row[0], receipt);
        }
        for (const [id, receipt] of versions.previous) versions.rows.set(id, receipt);
        versions.batch = versions.previous.size >= BATCH_THRESHOLD;
      }
      return versions;
    } catch {
      return;
    }
  }

  // 切り替え前にこの端末で照合済みの個別ファイルを再度転送しない。
  async verifiedSingle(post: Favorite, stamp: FileStamp) {
    const receipt = this.previous.get(post.id);
    return matches(receipt, stamp) && receipt?.digest === (await digest(post));
  }

  async saveGroups(groups: ReadonlyMap<string, Receipt>, { beforeRetire = false } = {}) {
    if (
      !beforeRetire &&
      this.grouped &&
      groups.size === this.groups.size &&
      [...groups].every(([name, stamp]) => {
        const prior = this.groups.get(name);
        return matches(prior, stamp) && prior?.digest === stamp.digest;
      })
    )
      return;
    try {
      await setMeta(CARD_VERSIONS_KEY, { account: this.account, rows: [], groups: Array.from(groups) });
    } catch (error) {
      // 整理中に通信が切れても、再起動時に欠落を検知できる状態にしてから旧ファイルを外す。
      if (beforeRetire) throw error;
      // 記録は再取得を省くためだけに使う。書き込めなければ次回は実体を確認する。
    }
    this.groups.clear();
    for (const [name, receipt] of groups) this.groups.set(name, receipt);
    this.grouped = true;
  }

  // Driveでは同じパスが別のファイルに置き換わることがある。Dropboxのrevはファイル版の識別子。
  private listedId(path: string) {
    if (this.listing) return drivePostIds(this.listing)?.get('/remotestorage' + path);
  }

  private matchingReceipt(id: string, path: string) {
    const receipt = this.previous.get(id);
    const revision = this.listing?.[path.slice(folder.length)]?.ETag;
    if (!receipt || !revision || revision !== receipt.revision) return;
    if (this.drive && (!receipt.file || receipt.file !== this.listedId(path))) return;
    return receipt;
  }

  // rs.js の全件先読みは大きい一覧で時間切れになる。新しい接続の初回から、
  // 端末で内容を検証でき、かつ毎回の一覧でも同じ版のカードだけを別に扱う。
  // 一度でも rs.js に渡したファイルは、この接続中は二度と一覧から省かない。
  private async prepareBatch(progress?: (done: number, total: number) => void) {
    const records = await batchRechecks(this.previous);
    for (let start = 0; start < records.length; start += 64) {
      const batch = records.slice(start, start + 64);
      await Promise.all(
        batch.map(async (post) => {
          const body = await validatedRecord(post);
          if (this.previous.get(body.id)?.digest === (await digest(body))) this.checked.set(body.id, body);
        }),
      );
      progress?.(start + batch.length, records.length);
    }
  }

  private splitListing(result: RemoteResponse): RemoteResponse {
    if (!this.listing) return result;
    const remaining = { ...this.listing };
    for (const id of this.previous.keys()) {
      const filename = id + '.json';
      if (this.checked.has(id) && this.matchingReceipt(id, folder + filename)) {
        delete remaining[filename];
      } else {
        this.checked.delete(id);
        this.previous.delete(id);
      }
    }
    return { ...result, body: remaining };
  }

  addChecked(posts: Map<string, Favorite>) {
    if (this.grouped) throw new ListingChanged();
    // 直前まで省略していた最後のカードを送信する場合も、キャッシュだけで
    // 「保存先に無い」と判定すると新規作成になってしまう。
    if (this.batch && !this.listing)
      throw new UserError(uiText('保存先の一覧を取得できませんでした。', 'Couldn’t list remote files.'));
    if (!this.listing) return;
    for (const [id, post] of this.checked) {
      if (posts.has(id)) continue;
      posts.set(id, post);
      this.reused.set(id, post.updatedAt);
    }
  }

  isChecked(id: string) {
    return this.checked.has(id) && this.reused.has(id);
  }

  get checkedCount() {
    return this.listing ? this.checked.size : 0;
  }

  // splitListing で今回の一覧と一致したカードだけが checked に残る。
  // 全件が一致した場合だけ返す。304 や前回の取得結果だけでは成立しない。
  get checkedListing(): ReadonlyMap<string, Favorite> | undefined {
    if (
      this.batch &&
      this.listing &&
      this.checked.size &&
      this.checked.size === Object.keys(this.listing).length
    )
      return this.checked;
  }

  // 端末側で編集中だったカードは、送信に先立って通常のキャッシュに取り込む。
  needsRead(changed: readonly Favorite[]) {
    let read = false;
    for (const post of changed) {
      if (this.previous.delete(post.id)) read = true;
    }
    return read;
  }

  private async reuse(id: string, path: string): Promise<RemoteResponse | undefined> {
    const receipt = this.matchingReceipt(id, path);
    if (!receipt) return;
    const local = await readRecheck(id);
    if (!local) return;
    const body = normalizePost(local);
    if ((await digest(body)) !== receipt.digest) return;
    if (this.matchingReceipt(id, path) !== receipt) return;
    this.reused.set(id, body.updatedAt);
    return { statusCode: 200, revision: receipt.revision, contentType: 'application/json', body };
  }

  // 版と本文は必ず同じ実取得から記録する。後から取得した一覧の版と古い本文を組み合わせない。
  async remember(remote: Remote, id: string, response: RemoteResponse) {
    const { revision } = response;
    if (response.statusCode !== 200 || !revision || typeof revision !== 'string') return;
    try {
      const path = folder + id + '.json';
      const cached = (remote as { _fileIdCache?: { get(path: string): unknown } })._fileIdCache;
      const file = this.drive ? (cached?.get('/remotestorage' + path) ?? this.listedId(path)) : undefined;
      if (this.drive && (typeof file !== 'string' || !file)) return;
      const raw = response.body;
      const post = normalizePost(typeof raw === 'string' ? JSON.parse(raw) : raw);
      if (post.id !== id || post.deletedAt || post.trashedAt) return;
      const hash = await digest(post);
      const previous = this.rows.get(id);
      if (previous?.revision === revision && previous.file === file && previous.digest === hash) return;
      this.rows.set(id, { revision, ...(typeof file === 'string' ? { file } : {}), digest: hash });
      this.changed = true;
    } catch {
      // データの妥当性は従来の読込処理で検証する。ここで解釈できなければ記録しない。
    }
  }

  // rs.js は getListing の段階で全カードを先読みする。少数なら起動時のみ端末から
  // 供給し、多数なら今回の完全な一覧で確認した分を別に扱う。送信後の直接確認は必ず実行する。
  async read<T>(
    remote: Remote,
    load: () => Promise<T>,
    receiving?: (received: number) => void,
    checking?: (done: number, total: number) => void,
  ) {
    const original = remote.get;
    const warming = this.previous.size > 0;
    const matched = this.dropboxMatched;
    this.dropboxMatched = false;
    // 一覧からは再利用できる件数が確定しない。実際に受信したカードだけを一度ずつ数える。
    const downloaded = new Set<string>();
    this.listing = undefined;
    this.reused.clear();
    if (this.batch && warming) {
      try {
        await this.prepareBatch(checking);
      } catch {
        this.previous.clear();
        this.checked.clear();
      }
    }
    remote.get = async (path, options) => {
      const id = card.exec(path)?.[1];
      if (this.batch && id) {
        this.previous.delete(id);
        this.checked.delete(id);
      }
      if (!this.batch && warming && id && !options?.ifMatch) {
        const hit = await this.reuse(id, path).catch(() => undefined);
        if (hit) return hit;
      }
      if (id && !options?.ifNoneMatch) receiving?.(downloaded.size);
      if (id && this.drive) useListedDriveId(remote, path, this.listedId(path));
      // Dropbox のフォルダー版は端末内のキャッシュから 304 になり得る。
      // 一部を省く間は毎回実際の一覧で版を確認し、編集したカードを一覧に戻す。
      const firstListing = this.batch && !this.listing && path === folder;
      const refresh = firstListing && options?.ifNoneMatch;
      const useCursor =
        firstListing &&
        matched &&
        this.previous.size >= DROPBOX_CURSOR_THRESHOLD &&
        this.checked.size < this.previous.size
          ? await prepareDropboxCursor(remote)
          : undefined;
      const result = await original.call(remote, path, refresh ? undefined : options);
      if (path === folder && result.statusCode !== 304) {
        // 別の端末がまとめて保存した場合も自動認識する。個別カード用の
        // キャッシュにグループを渡さず、呼び出し側で一覧から取り直す。
        if (
          result.statusCode === 200 &&
          result.body &&
          Object.keys(result.body).some((n) => packName.test(n))
        ) {
          this.grouped = true;
          return { ...result, body: {} };
        }
        this.listing =
          result.statusCode === 200 &&
          result.body &&
          typeof result.body === 'object' &&
          !Array.isArray(result.body)
            ? result.body
            : undefined;
        // 新規・削除・別端末の変更が1件でもあれば初回差分を省略しない。
        if (
          useCursor &&
          this.listing &&
          Object.keys(this.listing).length === this.previous.size &&
          Array.from(this.previous.keys()).every((id) => this.matchingReceipt(id, folder + id + '.json'))
        )
          useCursor();
        if (this.batch && warming) return this.splitListing(result);
      } else if (id && result.statusCode !== 304) {
        if (result.statusCode === 200 && receiving) {
          downloaded.add(id);
          receiving(downloaded.size);
        }
        this.reused.delete(id);
        await this.remember(remote, id, result);
      }
      return result;
    };
    try {
      const result = await load();
      // 照合中に一覧を取り直して版が変わった場合は、再確認の対象に残す。
      for (const id of this.reused.keys()) {
        if (!this.matchingReceipt(id, folder + id + '.json')) this.reused.delete(id);
      }
      await finishRechecks(this.reused);
      this.dropboxMatched = !this.drive && !!this.checkedListing && this.reused.size === this.checked.size;
      return result;
    } finally {
      receiving = undefined;
      remote.get = original;
      this.reused.clear();
      if (!this.batch) this.previous.clear();
      if (this.listing && !this.previous.size) this.batch = false;
      this.checked.clear();
      this.listing = undefined;
    }
  }

  async save(records: readonly Favorite[]) {
    // 完全削除やゴミ箱への移動後に古いファイルIDや内容の指紋を残さない。
    const active = new Set(
      records.filter((post) => !post.trashedAt && !post.deletedAt).map((post) => post.id),
    );
    for (const id of this.rows.keys()) {
      if (!active.has(id)) {
        this.rows.delete(id);
        this.changed = true;
      }
    }
    if (!this.changed) return;
    try {
      await setMeta(CARD_VERSIONS_KEY, { account: this.account, rows: Array.from(this.rows) });
      this.changed = false;
    } catch {
      // 空き容量が少なくても同期自体の成功を取り消さない。
    }
  }
}
