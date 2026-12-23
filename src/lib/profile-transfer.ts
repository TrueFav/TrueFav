import { uiText } from './i18n';
import { request } from './indexed-db';
import { inProfile, libraryDatabase, mainDatabase, openLibrary } from './profile-context';
import { verifyProfileKey } from './profile-crypto';
import { addCopies, transferEntries, trashCopiedCards, verifyCopies } from './profile-transfer-store';
import { openVault } from './profile-vault';
import { profiles, sameDescriptor, type Profile } from './profiles';
import { notifyMainTabs } from './repository-state';
import { LAST_SYNC_KEY } from './sync-queue';
import type { Favorite } from './types';
import { UserError } from './user-error';

export type TransferTarget = 'main' | Profile;
export interface ProfileTransfer {
  source: TransferTarget;
  destination: TransferTarget;
  key?: CryptoKey;
  selection: readonly Favorite[];
  move: boolean;
  check: () => void;
}

// 転送中も、タブ自身の保存先と鍵は一切切り替えない。宛先の接続だけを短時間借りる。
async function withDestination<T>(
  target: TransferTarget,
  key: CryptoKey | undefined,
  run: (db: IDBDatabase) => Promise<T>,
) {
  if (target === 'main') return run(await mainDatabase());
  const { id } = target.descriptor;
  const db = key ? await openVault(id, key) : await openLibrary('truefav-profile-' + id);
  try {
    return await run(db);
  } finally {
    db.close();
  }
}

async function checkCatalog({ source, destination, check }: ProfileTransfer) {
  const rows = await profiles();
  for (const p of [source, destination]) {
    if (p === 'main') continue;
    const row = rows.find((r) => r.descriptor.id === p.descriptor.id);
    if (
      !row ||
      row.writer !== p.writer ||
      row.account !== p.account ||
      row.enabled !== p.enabled ||
      !sameDescriptor(row.descriptor, p.descriptor)
    )
      throw new UserError(
        uiText(
          '設定が変わりました。転送先を選び直してください。',
          'Settings changed. Choose the destination again.',
        ),
      );
  }
  check();
}

async function copyAndVerify(input: ProfileTransfer) {
  const { destination, key, selection, move, check } = input;
  await checkCatalog(input);
  const entries = await transferEntries(await libraryDatabase(), selection);
  check();
  const added = await withDestination(destination, key, async (db) => {
    // この端末でまだ一度も受信していない一覧は「空」と判断できない。
    if (
      destination !== 'main' &&
      destination.account &&
      !(await request(db.transaction('meta').objectStore('meta').get(LAST_SYNC_KEY)))
    )
      throw new UserError(
        uiText(
          '先にこの端末で転送先を開き、一度同期を完了してください。',
          'Open the destination on this device and finish its first sync before transferring.',
        ),
      );
    await checkCatalog(input);
    return addCopies(db, entries, check);
  });
  let moved = 0;
  if (added.size) {
    // 暗号化先もメモリ上の控えではなく、端末から開き直して添付画像と本文まで照合する。
    // 両方を一つの取引にはできないので、中断時は元を残し、再試行時も上書きしない。
    await withDestination(destination, key, (db) => verifyCopies(db, added));
    try {
      if (move) {
        await checkCatalog(input);
        moved = await trashCopiedCards(added, check);
      }
    } finally {
      // 同期・バックアップを起こす通知は移動元の判定を終えてから。送るのは変更の有無だけ。
      if (destination === 'main') notifyMainTabs();
    }
  }
  return {
    added: [...added.keys()],
    moved,
    duplicates: entries.length - added.size,
    unavailable: selection.length - entries.length,
  };
}

export async function transferProfileCards(input: ProfileTransfer) {
  const { source, destination, key } = input;
  const from = source === 'main' ? 'main' : source.descriptor.id;
  const to = destination === 'main' ? 'main' : destination.descriptor.id;
  if ((source !== 'main') !== inProfile() || from === to) throw new Error('Invalid transfer');
  const locked = destination !== 'main' && !!destination.descriptor.lock;
  if (locked !== !!key) throw new Error('Invalid destination key');
  if (destination === 'main') return copyAndVerify(input);
  if (key) await verifyProfileKey(destination.descriptor, key);
  // 同じプロファイルを開くときと同じ排他制御。非対応ブラウザでも暗号化領域は保存時に版を照合。
  if (!globalThis.navigator?.locks) return copyAndVerify(input);
  return navigator.locks.request(
    'truefav:profile:' + destination.descriptor.id,
    { ifAvailable: true },
    (lock) => {
      if (!lock)
        throw new UserError(
          uiText('このプロファイルは別のタブで開いています。', 'This profile is open in another tab.'),
        );
      return copyAndVerify(input);
    },
  );
}
