import type { Remote } from 'remotestoragejs/release/types/remote';
import { checkPack, fingerprint, maxPackBytes, parseSyncFile } from './packed-format';
import { pinDirectory, pinFile } from './pin-path';
import { mergePinState, parsePinState, readPinState, type PinState } from './pins';
import { appearances, searches, type PreferenceFile } from './preference-files';
import { MAX_MERGE_ATTEMPTS, ongoingChanges } from './sync-cards';
import { checkCloudStatus, invalidSyncFile } from './sync-recovery';

type Store = Pick<Remote, 'get' | 'put'>;
type Listing = Record<string, { ETag: string; 'Content-Length'?: number }>;
type Entry<T> = Pick<PreferenceFile<T>, 'name' | 'parse' | 'read' | 'merge' | 'has' | 'enabled'>;

async function encode(state: unknown) {
  const digest = await fingerprint(JSON.stringify(state));
  const data = JSON.stringify({ state, digest });
  checkPack(new TextEncoder().encode(data).length <= maxPackBytes);
  return data;
}

async function decode<T>(data: unknown, file: Entry<T>): Promise<T> {
  try {
    const { state, digest } = parseSyncFile(data);
    const checked = file.parse(state);
    if (digest === (await fingerprint(JSON.stringify(checked)))) return checked;
  } catch {
    // 例外に含まれるタグや検索語を画面に出さない。
  }
  throw invalidSyncFile();
}

async function list(store: Store, check: () => void): Promise<Listing> {
  check();
  const listing = await store.get(pinDirectory);
  check();
  if (listing.statusCode === 404) return {};
  checkCloudStatus(listing.statusCode);
  const items = listing.body;
  checkPack(listing.statusCode === 200 && items && typeof items === 'object' && !Array.isArray(items));
  return items;
}

function revisionOf(items: Listing, name: string) {
  if (!Object.hasOwn(items, name)) return;
  const row = items[name];
  checkPack(row && typeof row.ETag === 'string' && row.ETag);
  if (row['Content-Length'] != null) checkPack(Number(row['Content-Length']) <= maxPackBytes);
  return row.ETag;
}

async function download<T>(store: Store, file: Entry<T>, revision: string, check: () => void) {
  const result = await store.get(pinDirectory + file.name);
  check();
  if (result.statusCode === 404) return;
  checkCloudStatus(result.statusCode);
  checkPack(result.statusCode === 200 && result.revision);
  if (result.revision !== revision) return;
  const state = await decode(result.body, file);
  check();
  return state;
}

class SyncedFile<T> {
  private confirmed?: { revision: string; state: T };
  constructor(private file: Entry<T>) {}

  // 取得の途中に別端末が書いたら、古い版では上書きせず一覧から読み直す。
  async sync(store: Store, listing: Listing, check: () => void) {
    const file = this.file;
    for (let attempt = 0; attempt < MAX_MERGE_ATTEMPTS; attempt++) {
      if (file.enabled && !(await file.enabled())) {
        this.confirmed = undefined;
        return;
      }
      const items = attempt ? await list(store, check) : listing;
      const revision = revisionOf(items, file.name);
      check();
      let remote: T | undefined;
      if (revision) {
        remote =
          this.confirmed?.revision === revision
            ? this.confirmed.state
            : await download(store, file, revision, check);
        if (!remote) continue;
        this.confirmed = { revision, state: remote };
      }
      let state = await file.read();
      check();
      if (!state) return;
      if (remote) {
        if (JSON.stringify(remote) === JSON.stringify(state)) return;
        await file.merge(remote);
        state = await file.read();
        check();
      }
      if (!state || !file.has(state) || JSON.stringify(state) === JSON.stringify(remote)) return;

      const text = await encode(state);
      if (file.enabled && !(await file.enabled())) return;
      check();
      const condition = revision ? { ifMatch: revision } : { ifNoneMatch: '*' };
      const saved = await store.put(pinDirectory + file.name, text, 'application/json', condition);
      check();
      if (saved.statusCode === 412) continue;
      checkCloudStatus(saved.statusCode);
      checkPack((saved.statusCode === 200 || saved.statusCode === 201) && saved.revision);
      if (file.enabled && !(await file.enabled())) return;
      check();
      const confirmed = await download(store, file, saved.revision, check);
      if (!confirmed) continue;
      if (JSON.stringify(confirmed) !== JSON.stringify(state)) throw invalidSyncFile();
      this.confirmed = { revision: saved.revision, state: confirmed };
      const current = await file.read();
      check();
      if (!current || JSON.stringify(confirmed) === JSON.stringify(current)) return;
    }
    throw ongoingChanges();
  }
}

const pins: Entry<PinState> = {
  name: pinFile,
  read: readPinState,
  has: (state) => !!(state.cards.length || state.tags.length),
  parse: parsePinState,
  merge: mergePinState,
};

// 3ファイルで一覧の取得を共有する。機能を使っていない保存先では追加通信しない。
export class PinSync {
  private pins = new SyncedFile(pins);
  private views = new SyncedFile(appearances);
  private searches = new SyncedFile(searches);

  async sync(store: Store, folderExists: boolean, check: () => void) {
    check();
    if (!folderExists) {
      const [marks, views, saved] = await Promise.all([readPinState(), appearances.read(), searches.read()]);
      check();
      if (!pins.has(marks) && !(views && appearances.has(views)) && !(saved && searches.has(saved))) return;
    }
    const listing = await list(store, check);
    await this.pins.sync(store, listing, check);
    await this.views.sync(store, listing, check);
    await this.searches.sync(store, listing, check);
  }
}
