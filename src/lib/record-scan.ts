import { request } from './indexed-db';
import type { Favorite } from './types';

type Visitor = (post: Favorite) => void;
const MiB = 1024 * 1024;

function visitBatch(batch: Favorite[], visit: Visitor) {
  let bytes = 0;
  for (const post of batch) {
    if (post.attachments) {
      for (const image of post.attachments.images) bytes += image.data.length;
    }
    visit(post);
  }
  return bytes;
}

// 直前の画像量から見積もる。画像が集中しているときは小分けにする。
function nextLimit(count: number, bytes: number, ahead: boolean) {
  const maximum = ahead ? 128 : 256;
  const budget = (ahead ? 8 : 16) * MiB;
  if (!bytes) return maximum;
  return Math.max(8, Math.min(maximum, Math.floor((budget * count) / bytes)));
}

type ReadResult = { batch: Favorite[] } | { error: unknown };

// 読み取り専用の一覧で、画像の多い区間だけ1回分先を予約する。
// IDも一度に全件は持たない。読み取りの途中で別のタブの変更が混ざらないよう同じトランザクションを使う。
async function readAhead(store: IDBObjectStore, keys: IDBValidKey[], limit: number, visit: Visitor) {
  const pending: Promise<ReadResult>[] = [];
  let start = 0;
  while (start < keys.length || pending.length) {
    while (pending.length < 2 && start < keys.length) {
      const count = Math.min(limit, keys.length - start);
      const range = IDBKeyRange.lowerBound(keys[start]);

      // 先の要求で中止しても、後続のエラーが未処理にならないよう、予約時に受け取っておく。
      const result = request<Favorite[]>(store.getAll(range, count)).then(
        (batch) => ({ batch }),
        (error: unknown) => ({ error }),
      );
      pending.push(result);
      start += count;
    }

    const result = await pending.shift()!;
    if ('error' in result) throw result.error;
    const bytes = visitBatch(result.batch, visit);
    limit = nextLimit(result.batch.length, bytes, true);
  }
  return limit;
}

// 先頭は64件だけ読む。通常の一覧と、保存元タグの追加などの書き込みは順に処理する。
export async function scanRecords(store: IDBObjectStore, visit: Visitor) {
  let after: IDBKeyRange | undefined;
  let limit = 64;

  for (;;) {
    const batch: Favorite[] = await request(store.getAll(after, limit));
    const bytes = visitBatch(batch, visit);
    if (batch.length < limit) return;
    after = IDBKeyRange.lowerBound(batch[batch.length - 1].id, true);

    // 小さな一覧や画像の少ない区間では、IDを先に読むための往復を増やさない。
    const ahead = store.transaction.mode === 'readonly' && bytes >= 2 * MiB;
    limit = nextLimit(batch.length, bytes, ahead);
    if (!ahead) continue;

    const keys = await request(store.getAllKeys(after, 4096));
    limit = await readAhead(store, keys, limit, visit);
    if (keys.length < 4096) return;
    after = IDBKeyRange.lowerBound(keys[keys.length - 1], true);
  }
}
