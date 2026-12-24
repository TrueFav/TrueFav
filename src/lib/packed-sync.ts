import type { CardVersions } from './card-versions';
import { validatedRecord } from './library-record';
import {
  applyMigrationReview,
  changedReview,
  migrationConflicts,
  type MigrationReview,
  type MigrationApproval,
} from './migration-review';
import {
  checkPack,
  decodePack,
  encodePack,
  groupOf,
  matches,
  packName,
  parseSyncFile,
  singleName,
  type FileStamp,
} from './packed-format';
import { inBatches, ListingChanged, PackTransfer } from './packed-transfer';
import { migrateSingleFiles } from './packed-migration';
import { missingSyncFile } from './sync-recovery';
import type { SyncChanges } from './sync-changes';
import {
  insertMissingRemote,
  listRecords,
  markBatchSynced,
  mergeRemote,
  rememberOutgoingMemos,
  type PendingMemoConflict,
} from './repository';
import type { SyncProgress } from './sync-progress';
import type { Favorite } from './types';

interface SyncOptions {
  store: PackTransfer;
  versions: CardVersions;
  conflicts: Map<string, PendingMemoConflict>;
  check: () => void;
  report: (details: SyncProgress) => void;
  approval?: MigrationApproval;
  onReview?: (review: MigrationReview) => void;
  onMigrationComplete?: () => void;
  changes?: SyncChanges;
}

function byGroup(posts: Iterable<Favorite>) {
  const groups = new Map<string, Favorite[]>();
  for (const post of posts) {
    const name = groupOf(post.id);
    const group = groups.get(name) ?? [];
    group.push(post);
    groups.set(name, group);
  }
  return groups;
}

function same(a: Favorite | undefined, b: Favorite) {
  return a && JSON.stringify(a) === JSON.stringify(b);
}

async function localRecords() {
  const current = await listRecords();
  const result = new Map<string, Favorite>();
  for (let start = 0; start < current.length; start += 64) {
    for (const post of await Promise.all(current.slice(start, start + 64).map(validatedRecord)))
      result.set(post.id, post);
  }
  return result;
}

// 読み込み中の状態は試行ごとに独立させる。サーバーの版が変わったら
// 一覧から取り直し、別の端末が同じファイル内の別のカードを更新した場合も統合する。
export async function syncPackedCards(options: SyncOptions) {
  const { store, versions, check, report, conflicts } = options;
  const files = await store.list();
  const singles = new Map<string, FileStamp>();
  const names = new Set<string>();
  for (const [name, stamp] of files) {
    if (packName.test(name)) names.add(name);
    else singles.set(singleName.exec(name)![1], stamp);
  }
  // 前回あったグループが見えない場合、手元の古いコピーで新規作成しない。
  for (const name of versions.groups.keys()) if (!names.has(name)) throw missingSyncFile();
  const before = await localRecords();
  const localGroups = byGroup(before.values());
  const received = new Map<string, Favorite>();
  const digests = new Map<string, string>();
  const copies = new Map<string, Favorite>();
  const changedSources = new Map<string, Favorite>();
  let downloaded = 0;
  await inBatches([...names], async (name) => {
    const stamp = files.get(name)!;
    const receipt = versions.groups.get(name);
    // 変更のないファイルは端末のカードから同じ内容を再構成できた場合だけ省略する。
    if (!singles.size && receipt && matches(receipt, stamp)) {
      const cards = localGroups.get(name) ?? [];
      const { digest } = await encodePack(name, cards);
      if (digest === receipt.digest) {
        for (const card of cards) received.set(card.id, card);
        digests.set(name, digest);
        return;
      }
    }
    const pack = await decodePack(name, await store.read(name, stamp));
    digests.set(name, pack.digest);
    for (const [id, card] of pack.records) {
      const source = pack.originals.get(id);
      if (source) {
        // 0.21.1の控えは元のファイルが必要。整理開始済みの組だけは
        // 個別ファイルがなくなった後も保存先のカードをそのまま使える。
        const single = singles.get(id);
        if (!single) {
          if (!pack.retiring) throw missingSyncFile();
        } else {
          if (!matches(single, source)) {
            // 同名の別ファイルに置き換わっていたら、更新日時だけで優先しない。
            if (single.file !== source.file) copies.set(id, card);
            else changedSources.set(id, card);
            continue;
          }
          // 未照合の組だけを根拠に元ファイルを消さない。個別の実体とも突き合わせる。
          if (!receipt || !matches(receipt, stamp) || receipt.digest !== pack.digest) {
            copies.set(id, card);
            continue;
          }
        }
      } else if (singles.has(id)) {
        // 移行後に旧版が同じIDを再送した場合、両方を読み、完全に同じ場合だけ整理する。
        copies.set(id, card);
        continue;
      }
      received.set(id, card);
    }
    downloaded += pack.records.size;
    report({ phase: 'receiving', received: downloaded });
  });

  // 従来の保存先を移行するときは、照合済みの端末で作業すれば全件再取得が不要。
  const remaining = [...singles].filter(([id]) => !received.has(id));
  const missing: [string, FileStamp][] = [];
  await inBatches(
    remaining,
    async ([id, stamp]) => {
      const post = before.get(id);
      if (post && !copies.has(id) && (await versions.verifiedSingle(post, stamp))) received.set(id, post);
      else missing.push([id, stamp]);
    },
    64,
  );
  if (missing.length) report({ phase: 'receiving', received: downloaded });
  await inBatches(missing, async ([id, stamp]) => {
    const raw = await store.read(id + '.json', stamp);
    const post = await validatedRecord(parseSyncFile(raw));
    checkPack(post.id === id);
    received.set(id, post);
    report({ phase: 'receiving', received: ++downloaded });
  });

  check();
  if (singles.size) {
    const review = migrationConflicts(copies, changedSources, received, before, files);
    try {
      applyMigrationReview(review, options.approval, received);
    } catch (error) {
      if (review.size) options.onReview?.(review);
      throw error;
    }
    if (options.approval) {
      await store.verifyListing(files);
      check();
    }
    await migrateSingleFiles({ store, versions, files, singles, received, digests, report });
    options.onMigrationComplete?.();
    if (review.size) options.changes?.sent(review.keys());
    for (const id of singles.keys()) names.add(groupOf(id));
    check();
  } else if (options.approval) throw changedReview();
  const review = new Map<string, PendingMemoConflict>();
  const different = [...received.values()].filter((post) => !same(before.get(post.id), post));
  const added = await insertMissingRemote(different.filter((post) => !before.has(post.id)));
  options.changes?.received(added);
  for (const post of different) {
    check();
    if (added.has(post.id)) continue;
    let unverified = false;
    const applied = await mergeRemote(post, {
      onConflict: (conflict) => review.set(post.id, conflict),
      onUnverified: () => {
        unverified = true;
      },
    });
    if (applied) options.changes?.received([post.id]);
    if (unverified) await markBatchSynced([post]);
  }
  conflicts.clear();
  for (const [id, conflict] of review) conflicts.set(id, conflict);

  // 照合中の編集を送信対象に混ぜない。端末側に新しい変更があれば次の試行で再照合する。
  const current = different.length ? await localRecords() : before;
  for (const [id, post] of current) {
    if (!same(before.get(id), post) && !same(received.get(id), post) && !review.has(id)) {
      throw new ListingChanged();
    }
  }
  const changed = [...current.values()].filter((p) => !review.has(p.id) && !same(received.get(p.id), p));
  check();
  if (changed.length) {
    report({ phase: 'sending', total: changed.length });
    await rememberOutgoingMemos(changed);
  }

  const uploads = byGroup(changed);
  for (const [name, posts] of uploads) {
    names.add(name);
    for (const post of posts) received.set(post.id, post);
  }

  const expected = new Map(files);
  const groups = byGroup(received.values());
  const receipts = new Map<string, FileStamp & { digest: string }>();
  let done = 0;
  const verifying = () => report({ phase: 'verifying', done, total: received.size });
  await inBatches([...names], async (name) => {
    const records = groups.get(name) ?? [];
    const pack = await encodePack(name, records);
    let stamp = files.get(name);
    if (!stamp || digests.get(name) !== pack.digest) {
      stamp = await store.write(name, pack.text, stamp, verifying);
      expected.set(name, stamp);
      // 別の組で再照合になっても、この組で読み戻せた変更は送信済み。
      const sent = uploads.get(name);
      if (sent) options.changes?.sent(sent.map((post) => post.id));
    }
    receipts.set(name, { ...stamp, digest: pack.digest });
    done += records.length;
    verifying();
  });

  // 一部だけ送れた場合も、次回は保存済みの版を使って残りから続ける。
  // 他の端末の書き込みや、確定前に消えたファイルを見落とさない。
  if (changed.length || [...expected].some(([name, stamp]) => !matches(stamp, files.get(name)))) {
    await store.verifyListing(expected);
  }
  check();
  const confirmed = [...received.values()].filter((post) => !review.has(post.id));
  await markBatchSynced(confirmed);
  await versions.saveGroups(receipts);
  return confirmed;
}
