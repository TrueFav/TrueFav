import { webext } from './extension';
import { uiText } from './i18n';
import { commitWrites, request } from './indexed-db';
import { inProfile, libraryDatabase } from './profile-context';
import { prefixRange } from './repository-state';
import { linkPins, linkPinsKey } from './side-panel';
import {
  addPins,
  arrangePins,
  changeMark,
  mergePins,
  parseMarks,
  parsePinState,
  pinnedIds,
  type PinKind,
  type PinMark,
  type PinState,
} from './pin-state';
import type { Favorite } from './types';
import { UserError } from './user-error';

export { mergePins, parsePinState, type PinMark, type PinState } from './pin-state';
export const cardPinPrefix = 'library-card-pin:';
export const libraryShortcutsKey = 'truefav-library-shortcuts-v1';
const tagMarksKey = 'truefav-tag-pin-history';
const migratedKey = 'truefav-link-pins-imported';
const topic = 'truefav-library-card-pins';

type Listener = (received?: boolean) => void;
const listeners = new Set<Listener>();
let channel: BroadcastChannel | undefined;

// 追加プロファイルのデータはその一覧を開いている画面だけで扱う。通知にIDや本文は載せない。
function broadcast() {
  if (
    !inProfile() &&
    typeof BroadcastChannel !== 'undefined' &&
    (typeof window !== 'undefined' || 'ServiceWorkerGlobalScope' in globalThis)
  ) {
    if (!channel) {
      channel = new BroadcastChannel(topic);
      (channel as BroadcastChannel & { unref?: () => void }).unref?.();
      channel.onmessage = ({ data }) => {
        if (!inProfile()) for (const notify of listeners) notify(data === 'received');
      };
    }
    return channel;
  }
}
export function onPinsChanged(listener: Listener) {
  listeners.add(listener);
  broadcast();
  return () => {
    listeners.delete(listener);
  };
}
export function notifyPins(received = false) {
  for (const notify of listeners) notify(received);
  broadcast()?.postMessage(received ? 'received' : 'changed');
}

async function cardMarks(meta: IDBObjectStore) {
  const rows = await request<PinMark[]>(meta.getAll(prefixRange(cardPinPrefix)));
  return parseMarks(
    rows.map((row) => (row.at === undefined ? { id: row.id, at: 1, order: 2 ** 40 + row.order } : row)),
    'card',
  );
}
function saveCards(meta: IDBObjectStore, before: PinMark[], after: PinMark[]) {
  const existing = new Map(before.map((m) => [m.id, m]));
  let changed = false;
  for (const m of after) {
    const current = existing.get(m.id);
    if (current?.at === m.at && current.order === m.order && current.movedAt === m.movedAt) continue;
    meta.put(m, cardPinPrefix + m.id);
    changed = true;
  }
  return changed;
}

// タグ名の一覧は旧版や検索画面も読む。同期用の時刻は別に置き、検索条件を送らない。
type Shortcuts = { searches: unknown[]; pinned: string[] };
async function tagData(meta: IDBObjectStore) {
  const local = (await request<Shortcuts | undefined>(meta.get(libraryShortcutsKey))) ?? {
    searches: [],
    pinned: [],
  };
  if (!Array.isArray(local.searches) || !Array.isArray(local.pinned)) throw Error('Invalid shortcuts');
  const history = await request<PinMark[] | undefined>(meta.get(tagMarksKey));
  const marks = history ? parseMarks(history, 'tag') : [];
  if (!history || JSON.stringify(local.pinned) !== JSON.stringify(pinnedIds(marks))) {
    // 従来のタグ順を最古の版として採用。未変更の検索条件はそのまま残す。
    const legacy = local.pinned.map((id, i) => ({ id, order: 2 ** 40 + local.pinned.length - i, at: 1 }));
    const active = new Set(local.pinned);
    return {
      local,
      marks: parseMarks([...legacy, ...marks.filter((m) => !m.order && !active.has(m.id))], 'tag'),
    };
  }
  return { local, marks };
}

function saveTags(
  meta: IDBObjectStore,
  { local, marks }: { local: Shortcuts; marks: PinMark[] },
  after: PinMark[],
) {
  if (JSON.stringify(marks) === JSON.stringify(after)) return false;
  meta.put(after, tagMarksKey);
  local.pinned = pinnedIds(after);
  if (local.searches.length || local.pinned.length) meta.put(local, libraryShortcutsKey);
  else meta.delete(libraryShortcutsKey);
  return true;
}

// 検索条件とタグの既存の保存処理から、同じトランザクション内で呼ぶ。
export async function recordTagPins(meta: IDBObjectStore, ids: readonly string[], append = false) {
  const { marks } = await tagData(meta);
  const keep = new Set(ids);
  const next = addPins(
    marks.map((m) => (m.order && !keep.has(m.id) ? changeMark(m.id, 0, m) : m)),
    ids,
    append ? 'last' : 'first',
  );
  if (JSON.stringify(marks) === JSON.stringify(next)) return false;
  meta.put(next, tagMarksKey);
  return true;
}

let migration: Promise<void> | undefined;
export async function ensurePins() {
  if (inProfile() || !webext()?.runtime?.id || !webext()?.storage?.local) return;
  // 古い設定は消さず、端末ごとに一度だけ新しい一覧の末尾に取り込む。
  migration ??= migrateLinks().catch((error) => {
    migration = undefined;
    throw error;
  });
  return migration;
}

async function migrateLinks() {
  const db = await libraryDatabase();
  if (await request(db.transaction('meta').objectStore('meta').get(migratedKey))) return;
  const stored = await webext().storage.local.get(linkPinsKey);
  const ids = linkPins(stored[linkPinsKey]);
  const tx = db.transaction(['posts', 'meta'], 'readwrite');
  const meta = tx.objectStore('meta');
  let changed = false;
  await commitWrites(tx, async () => {
    if (await request(meta.get(migratedKey))) return;
    if (ids.length) {
      const marks = await cardMarks(meta);
      const known = new Set(marks.map((m) => m.id));
      const valid = await existingCards(
        tx,
        ids.filter((id) => !known.has(id)),
      );
      changed = saveCards(meta, marks, addPins(marks, valid, 'last', true));
    }
    meta.put(true, migratedKey);
  });
  if (changed) notifyPins();
}

async function existingCards(tx: IDBTransaction, ids: readonly string[]) {
  const store = tx.objectStore('posts');
  const records = await Promise.all(ids.map((id) => request<Favorite | undefined>(store.get(id))));
  return records.flatMap((row) => (row && !row.deletedAt && !row.trashedAt ? [row.id] : []));
}

export async function readPinState(): Promise<PinState> {
  await ensurePins();
  const meta = (await libraryDatabase()).transaction('meta').objectStore('meta');
  const [cards, tags] = await Promise.all([cardMarks(meta), tagData(meta)]);
  return { version: 1, cards, tags: tags.marks };
}
export async function listCardPins() {
  await ensurePins();
  return pinnedIds(await cardMarks((await libraryDatabase()).transaction('meta').objectStore('meta')));
}
export async function listTagPins() {
  return pinnedIds((await tagData((await libraryDatabase()).transaction('meta').objectStore('meta'))).marks);
}

async function write(edit: (tx: IDBTransaction, meta: IDBObjectStore) => Promise<boolean>, received = false) {
  await ensurePins();
  const tx = (await libraryDatabase()).transaction(['meta', 'posts'], 'readwrite');
  const meta = tx.objectStore('meta');
  let changed = false;
  await commitWrites(tx, async () => {
    changed = await edit(tx, meta);
  });
  if (changed) notifyPins(received);
  return changed;
}
// まとめて変更しても同期・ウィジェットへの通知は一度。再作成された同じURLは対象外。
export async function setSelectedPins(cards: readonly Pick<Favorite, 'id' | 'savedAt'>[], pinned: boolean) {
  const targets = new Map(cards.map((card) => [card.id, card.savedAt]));
  if (!targets.size) return 0;
  let count = 0;
  await write(async (tx, meta) => {
    const ids = [...targets.keys()];
    const posts = tx.objectStore('posts');
    for (let i = 0; i < ids.length; i += 64) {
      const batch = ids.slice(i, i + 64);
      const rows = await Promise.all(batch.map((id) => request<Favorite | undefined>(posts.get(id))));
      if (
        rows.some((row, n) => !row || row.trashedAt || row.deletedAt || row.savedAt !== targets.get(batch[n]))
      )
        throw new UserError(
          uiText(
            '一覧が変わりました。カードを選択し直してください。',
            'The selection changed. Select the cards again.',
          ),
        );
    }
    const before = await cardMarks(meta);
    const after = pinned
      ? addPins(before, ids, 'first')
      : before.map((mark) => (mark.order && targets.has(mark.id) ? changeMark(mark.id, 0, mark) : mark));
    count = Math.abs(pinnedIds(after).length - pinnedIds(before).length);
    return saveCards(meta, before, after);
  });
  return count;
}

export async function setCardPin(id: string, pinned: boolean) {
  await write(async (tx, meta) => {
    const marks = await cardMarks(meta);
    if (pinned) {
      const post = await request<Favorite | undefined>(tx.objectStore('posts').get(id));
      if (!post || post.deletedAt || post.trashedAt)
        throw new UserError(uiText('保存先の投稿が見つかりません。', 'Saved post not found.'));
      return saveCards(meta, marks, addPins(marks, [id], 'first'));
    }
    const old = marks.find((m) => m.id === id);
    if (!old?.order) return false;
    meta.put(changeMark(id, 0, old), cardPinPrefix + id);
    return true;
  });
}

// 完全削除と同じトランザクションで、過去に固定されていた場合だけ解除記録を残す。
const pendingNotification = new WeakSet<IDBTransaction>();
export async function dropCardPin(tx: IDBTransaction, id: string) {
  const meta = tx.objectStore('meta');
  const key = cardPinPrefix + id;
  const old = await request<PinMark | undefined>(meta.get(key));
  if (!old?.order) return;
  meta.put(changeMark(id, 0, old), key);
  if (!pendingNotification.has(tx)) {
    pendingNotification.add(tx);
    tx.addEventListener('complete', () => notifyPins(), { once: true });
  }
}

export async function reorderPins(kind: PinKind, ids: readonly string[]) {
  await write(async (_tx, meta) => {
    if (kind === 'card') {
      const before = await cardMarks(meta);
      return saveCards(meta, before, arrangePins(before, ids));
    }
    const before = await tagData(meta);
    return saveTags(meta, before, arrangePins(before.marks, ids));
  });
}

export async function importPins(cards: readonly string[], tags: readonly string[]) {
  const added = { cards: 0, tags: 0 };
  const requested = (ids: readonly string[], kind: PinKind) => {
    const unique = [...new Set(ids)];
    parseMarks(
      unique.map((id) => ({ id, at: 1, order: 1 })),
      kind,
    );
    return unique;
  };
  const cardIds = requested(cards, 'card'),
    tagIds = requested(tags, 'tag');
  if (!cardIds.length && !tagIds.length) return added;
  await write(async (tx, meta) => {
    const old = await cardMarks(meta);
    const before = await tagData(meta);
    const next = addPins(old, await existingCards(tx, cardIds), 'last');
    const nextTags = addPins(before.marks, tagIds, 'last');
    added.cards = pinnedIds(next).length - pinnedIds(old).length;
    added.tags = pinnedIds(nextTags).length - pinnedIds(before.marks).length;
    saveCards(meta, old, next);
    saveTags(meta, before, nextTags);
    return !!(added.tags || added.cards);
  });
  return added;
}

export async function mergePinState(input: PinState) {
  const incoming = parsePinState(input);
  return write(async (tx, meta) => {
    const cards = await cardMarks(meta),
      tags = await tagData(meta);
    const next = mergePins({ version: 1, cards, tags: tags.marks }, incoming);
    // 古いピンだけ届いても、完全削除済みのカードには設定を復活させない。
    const active = new Map(cards.map((m) => [m.id, m]));
    const changed = next.cards.filter((m) => m.order && m !== active.get(m.id));
    const store = tx.objectStore('posts');
    await Promise.all(
      changed.map(async (mark) => {
        const post = await request<Favorite | undefined>(store.get(mark.id));
        if (post?.deletedAt) {
          delete mark.movedAt;
          Object.assign(mark, changeMark(mark.id, 0, mark));
        }
      }),
    );
    const saved = saveCards(meta, cards, next.cards);
    return saveTags(meta, tags, next.tags) || saved;
  }, true);
}
