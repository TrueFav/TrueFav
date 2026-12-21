import type { Remote, RemoteResponse } from 'remotestoragejs/release/types/remote';
import type { CloudCredentials } from './cloud-auth';
import { drivePostIds } from './drive-pagination';
import { CARD_VERSIONS_KEY, finishRechecks, getMeta, readRecheck, setMeta } from './repository';
import { normalizePost } from './validation';
import type { Favorite } from './types';

const folder = '/truefav/posts/';
const card = /^\/truefav\/posts\/(\d{1,30}|web-[a-f0-9]{64})\.json$/;
type Receipt = { revision: string; file?: string; digest: string };
type Snapshot = { account: string; rows: [string, Receipt][] };

async function digest(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
}

// あくまで端末内の読み込み最適化。照合記録がない、読めない、または壊れている場合は実体を取得する。
export class CardVersions {
  private changed = false;
  private readonly rows = new Map<string, Receipt>();
  private readonly previous = new Map<string, Receipt>();
  private readonly reused = new Map<string, string>();
  private listing?: Record<string, { ETag?: string }>;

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
      }
      return versions;
    } catch {
      return;
    }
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

  // rs.js は getListing の段階で全カードを先読みする。起動直後の読み込み中だけ、今回の
  // 完全な一覧に一致した版を端末から供給する。送信・送信後の直接確認には介入しない。
  async read<T>(remote: Remote, load: () => Promise<T>) {
    const original = remote.get;
    const warming = this.previous.size > 0;
    this.listing = undefined;
    this.reused.clear();
    remote.get = async (path, options) => {
      const id = card.exec(path)?.[1];
      if (warming && id && !options?.ifMatch) {
        const hit = await this.reuse(id, path).catch(() => undefined);
        if (hit) return hit;
      }
      const result = await original.call(remote, path, options);
      if (path === folder && result.statusCode !== 304) {
        this.listing =
          result.statusCode === 200 && result.body && typeof result.body === 'object'
            ? result.body
            : undefined;
      } else if (id && result.statusCode !== 304) {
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
      return result;
    } finally {
      remote.get = original;
      this.reused.clear();
      this.previous.clear();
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
