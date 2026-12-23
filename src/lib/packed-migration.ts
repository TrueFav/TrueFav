import type { CardVersions } from './card-versions';
import { checkPack, decodePack, encodePack, groupOf, matches, type FileStamp } from './packed-format';
import { inBatches, type PackTransfer } from './packed-transfer';
import type { SyncProgress } from './sync-progress';
import type { Favorite } from './types';

interface Migration {
  store: PackTransfer;
  versions: CardVersions;
  files: Map<string, FileStamp>;
  singles: ReadonlyMap<string, FileStamp>;
  received: ReadonlyMap<string, Favorite>;
  digests: Map<string, string>;
  report: (details: SyncProgress) => void;
}

// 端末の未送信の編集を混ぜず、保存先にあるデータだけで移行する。
// 端末の記録に頼らず、別の端末でも途中から続行できるようにする。
export async function migrateSingleFiles({
  store,
  versions,
  files,
  singles,
  received,
  digests,
  report,
}: Migration) {
  const groups = new Map<string, Favorite[]>();
  for (const id of singles.keys()) {
    checkPack(received.has(id));
    const name = groupOf(id);
    if (!groups.has(name)) groups.set(name, []);
  }
  // 同じ組にある、新形式でしか保存されていないカードも必ず含める。
  for (const card of received.values()) groups.get(groupOf(card.id))?.push(card);
  const names = [...groups.keys()].sort();
  let verified = 0;
  const progress = () => report({ phase: 'verifying', done: verified, total: singles.size });
  progress();

  // 全組を保存して読み戻すまでは、個別ファイルに一切触れない。
  await inBatches(names, async (name) => {
    const cards = groups.get(name)!;
    const pack = await encodePack(name, cards, singles, 2);
    if (digests.get(name) !== pack.digest) {
      const stamp = await store.write(name, pack.text, files.get(name));
      files.set(name, stamp);
      digests.set(name, pack.digest);
    }
    verified += cards.filter((card) => singles.has(card.id)).length;
    progress();
  });
  checkPack(verified === singles.size);
  await store.verifyListing(files);
  // この後に通信が切れ、保存先から組も消えた場合、次回は不完全な一覧で
  // 同期を確定しない。端末に記録するのは版と照合用の値だけ。
  const verifiedGroups = new Map<string, FileStamp & { digest: string }>();
  for (const [name, digest] of digests) verifiedGroups.set(name, { ...files.get(name)!, digest });
  await versions.saveGroups(verifiedGroups, { beforeRetire: true });

  // 長い移行中に他端末が組を更新していないか、片付ける直前にも版と内容を確認する。
  // 応答を失っても、形式2の組に記録した元の版と次回の一覧から進捗を判断できる。
  let done = 0;
  for (const name of names) {
    const stamp = files.get(name)!;
    const saved = await decodePack(name, await store.read(name, stamp));
    checkPack(saved.retiring && saved.digest === digests.get(name));
    const ids = groups
      .get(name)!
      .filter((card) => singles.has(card.id))
      .map((card) => card.id);
    checkPack(saved.originals.size === ids.length);
    for (const id of ids) checkPack(matches(saved.originals.get(id), singles.get(id)!));
    await inBatches(ids, async (id) => {
      await store.retire(id, singles.get(id)!);
      files.delete(id + '.json');
      report({ phase: 'retiring', done: ++done, total: singles.size });
    });
  }
  await store.verifyListing(files);
  // ここから通常の同期に戻る。形式2と形式1は必ず異なるダイジェストになるため、
  // 編集がない組も版を指定して書き戻し、個別ファイルへの参照を外す。
}
