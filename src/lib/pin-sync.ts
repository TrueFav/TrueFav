import type { Remote } from 'remotestoragejs/release/types/remote';
import { checkPack, fingerprint, maxPackBytes, parseSyncFile } from './packed-format';
import { pinDirectory, pinFile } from './pin-path';
import { mergePinState, parsePinState, readPinState, type PinState } from './pins';
import { MAX_MERGE_ATTEMPTS, ongoingChanges } from './sync-cards';
import { checkCloudStatus, invalidSyncFile } from './sync-recovery';

type Store = Pick<Remote, 'get' | 'put'>;
type Confirmed = { revision: string; state: PinState };
const path = pinDirectory + pinFile;

async function encode(state: PinState) {
  const digest = await fingerprint(JSON.stringify(state));
  const data = JSON.stringify({ state, digest });
  checkPack(new TextEncoder().encode(data).length <= maxPackBytes);
  return data;
}

async function decode(data: unknown): Promise<PinState> {
  try {
    const { state, digest } = parseSyncFile(data);
    const pins = parsePinState(state);
    if (digest === (await fingerprint(JSON.stringify(pins)))) return pins;
  } catch {
    // ファイルの内容や例外に含まれるタグを画面に出さない。
  }
  throw invalidSyncFile();
}

async function revisionOf(store: Store, check: () => void) {
  const listing = await store.get(pinDirectory);
  check();
  if (listing.statusCode === 404) return;
  checkCloudStatus(listing.statusCode);
  const items = listing.body;
  checkPack(listing.statusCode === 200 && items && typeof items === 'object' && !Array.isArray(items));
  if (!Object.hasOwn(items, pinFile)) return;
  const row = items[pinFile];
  checkPack(row && typeof row.ETag === 'string' && row.ETag);
  if (row['Content-Length'] != null) checkPack(Number(row['Content-Length']) <= maxPackBytes);
  return row.ETag as string;
}

async function download(store: Store, revision: string, check: () => void) {
  const result = await store.get(path);
  check();
  if (result.statusCode === 404) return;
  checkCloudStatus(result.statusCode);
  checkPack(result.statusCode === 200 && result.revision);
  if (result.revision !== revision) return;
  const state = await decode(result.body);
  check();
  return state;
}

// メインの保存先に接続している間だけ、検証済みの版を再利用する。
// カード本文を編集したり、検索条件や端末ごとの表示設定を送ったりしない。
export class PinSync {
  private confirmed?: Confirmed;

  async sync(store: Store, folderExists: boolean, check: () => void) {
    check();
    if (!folderExists) {
      const first = await readPinState();
      check();
      if (!first.cards.length && !first.tags.length) return;
    }

    // 取得の途中に別端末が書いたら、古い版では上書きせず一覧から読み直す。
    for (let attempt = 0; attempt < MAX_MERGE_ATTEMPTS; attempt++) {
      const revision = await revisionOf(store, check);
      let remote: PinState | undefined;
      if (revision) {
        remote =
          this.confirmed?.revision === revision
            ? this.confirmed.state
            : await download(store, revision, check);
        if (!remote) continue;
        this.confirmed = { revision, state: remote };
      }
      let state = await readPinState();
      check();
      if (remote) {
        if (JSON.stringify(remote) === JSON.stringify(state)) return;
        await mergePinState(remote);
        state = await readPinState();
        check();
      }
      if ((!state.cards.length && !state.tags.length) || JSON.stringify(state) === JSON.stringify(remote))
        return;

      const text = await encode(state);
      check();
      const condition = revision ? { ifMatch: revision } : { ifNoneMatch: '*' };
      const saved = await store.put(path, text, 'application/json', condition);
      check();
      if (saved.statusCode === 412) continue;
      checkCloudStatus(saved.statusCode);
      checkPack((saved.statusCode === 200 || saved.statusCode === 201) && saved.revision);
      const confirmed = await download(store, saved.revision, check);
      if (!confirmed) continue;
      if (JSON.stringify(confirmed) !== JSON.stringify(state)) throw invalidSyncFile();
      this.confirmed = { revision: saved.revision, state: confirmed };
      // 送信中に端末でもう一度ピンを編集した場合は、最新の状態を照合し直す。
      const current = await readPinState();
      check();
      if (JSON.stringify(confirmed) === JSON.stringify(current)) return;
    }
    throw ongoingChanges();
  }
}
