import type { Favorite } from './types';
import type { Profile, ProfileStore } from './profiles';
import { readDescriptor, sameDescriptor } from './profiles';
import { openProfile, sealProfile } from './profile-vault';
import { hasUnsentArticles, profileArticles, receiveArticles } from './profile-articles';
import {
  articleChangeStamp,
  commitSyncResult,
  listRecords,
  mergeRemote,
  pendingIds,
  preferRemote,
  seedProfile,
  validatedRecord,
  type PendingMemoConflict,
} from './repository';
import { openedProfile, libraryDatabase } from './profile-context';
import { commitWrites, request } from './indexed-db';
import { profileSnapshot } from './profile-usage';
import { mergePins, mergePinState, parsePinState, readPinState, type PinState } from './pins';
import { appearances, searches, type PreferenceFile } from './preference-files';

type Snapshot = ReturnType<typeof profileSnapshot>;

function requireValid(value: unknown): asserts value {
  if (!value) throw new Error('Invalid profile snapshot');
}
const context = (name: string) => 'truefav:cards:1:' + name;
const file = (p: Profile) => p.descriptor.id + '.' + p.writer + '.data';

export async function encodeProfileData(
  p: Profile,
  key: CryptoKey | undefined,
  posts: Favorite[],
  articles: unknown[],
  pins?: PinState,
) {
  requireValid(!!p.descriptor.lock === !!key);
  const data = profileSnapshot(p, posts, articles, pins);
  const text = JSON.stringify(data);
  return key ? sealProfile(key, context(file(p)), text) : text;
}

export async function decodeProfileData(p: Profile, key: CryptoKey | undefined, name: string, text: string) {
  requireValid(!!p.descriptor.lock === !!key);
  const item: Snapshot = JSON.parse(key ? await openProfile(key, context(name), text) : text);
  requireValid(
    item?.format === 1 &&
      item.id === p.descriptor.id &&
      item.id + '.' + item.writer + '.data' === name &&
      Array.isArray(item.posts) &&
      Array.isArray(item.articles),
  );
  if (item.pins !== undefined) item.pins = parsePinState(item.pins);
  return item;
}

export async function profileCopies(
  p: Profile,
  key: CryptoKey | undefined,
  store: ProfileStore,
  check: () => void,
) {
  const id = p.descriptor.id;
  check();
  requireValid(p.enabled && p.account && !!p.descriptor.lock === !!key);
  const descriptor = await readDescriptor(store, id);
  check();
  const files = (await store.list()).filter((name) => name.startsWith(id + '.'));
  const names = files.filter((name) => name.endsWith('.data'));
  if (descriptor) requireValid(sameDescriptor(descriptor, p.descriptor));
  else {
    requireValid(!files.length);
    check();
    await store.write(id + '.profile', JSON.stringify(p.descriptor));
  }
  const remote = new Map<string, Favorite>();
  const articles: unknown[] = [];
  let pins: PinState = { version: 1, cards: [], tags: [] };
  let own: Snapshot | undefined;
  for (const name of names) {
    check();
    const raw = await store.read(name);
    requireValid(raw);
    const copy = await decodeProfileData(p, key, name, raw);
    if (name === file(p)) own = copy;
    if (copy.pins) pins = mergePins(pins, copy.pins);
    for (const input of copy.posts) {
      const post = await validatedRecord(input);
      if (preferRemote(post, remote.get(post.id))) remote.set(post.id, post);
    }
    for (const article of copy.articles) articles.push(article);
  }
  return { remote, own, articles, pins, files };
}

// ピンの旧形式と本文ファイルを保ち、許可のない端末は検索語を含むファイルを読まない。
// プロファイルごと、端末ごとに書き込み先を分離し、保護済みの一覧では同じ鍵で暗号化する。
async function syncPreferences<T>(
  entry: PreferenceFile<T>,
  p: Profile,
  key: CryptoKey | undefined,
  store: ProfileStore,
  files: string[],
  check: () => void,
) {
  if (entry.enabled && !(await entry.enabled())) return;
  const target = p.descriptor.id + '.' + p.writer + entry.profileSuffix;
  const scope = (name: string) => 'truefav:preferences:1:' + name;
  let remote: T | undefined;
  for (const name of files.filter((n) => n.endsWith(entry.profileSuffix)).sort()) {
    if (entry.enabled && !(await entry.enabled())) return;
    check();
    const raw = await store.read(name);
    requireValid(raw);
    const data = JSON.parse(key ? await openProfile(key, scope(name), raw) : raw);
    requireValid(data?.file === name && data?.version === 1);
    const next = entry.parse(data.state);
    remote = remote ? entry.combine(remote, next) : next;
  }
  check();
  const local = await entry.read();
  check();
  if (!local || JSON.stringify(local) === JSON.stringify(remote)) return;
  if (remote) await entry.merge(remote);
  const current = remote ? await entry.read() : local;
  if (!current || !entry.has(current) || JSON.stringify(current) === JSON.stringify(remote)) return;
  const text = JSON.stringify({ version: 1, file: target, state: current });
  const encoded = key ? await sealProfile(key, scope(target), text) : text;
  if (entry.enabled && !(await entry.enabled())) return;
  check();
  await store.write(target, encoded);
  check();
  if (entry.enabled && !(await entry.enabled())) return;
  check();
  requireValid((await store.read(target)) === encoded);
}

// 同じ端末の最新の控えだけを置き換える。別の端末が直前に書いたファイルには触らない。
export async function syncProfile(
  p: Profile,
  key: CryptoKey | undefined,
  store: ProfileStore,
  check: () => void,
) {
  const selected = openedProfile();
  requireValid(selected && selected.id === p.descriptor.id && selected.locked === !!p.descriptor.lock);
  const { remote, own, articles, pins, files } = await profileCopies(p, key, store, check);
  check();
  const local = new Map((await listRecords()).map((post) => [post.id, post]));
  const conflicts = new Map<string, PendingMemoConflict>();
  check();
  const seeded = !local.size && (await seedProfile(remote));
  for (const post of remote.values()) {
    check();
    if (seeded && !post.deletedAt) continue;
    if (JSON.stringify(local.get(post.id)) === JSON.stringify(post)) continue;
    await mergeRemote(post, { onConflict: (c) => conflicts.set(c.id, c) });
  }
  check();
  if (conflicts.size) return [...conflicts.values()];
  const posts = await listRecords();
  await receiveArticles(articles, posts, check);
  const articleStamp = await articleChangeStamp();
  const bodies = await profileArticles(posts);
  check();
  // プロファイルの鍵と同じ範囲で端末ごとのピンを照合。読むだけの端末に
  // 別の端末のピンが届いたことでは、新たな全件コピーを作らない。
  let currentPins = await readPinState();
  if ((pins.cards.length || pins.tags.length) && JSON.stringify(pins) !== JSON.stringify(currentPins)) {
    check();
    await mergePinState(pins);
    currentPins = await readPinState();
  }
  const pinsChanged = JSON.stringify(currentPins) !== JSON.stringify(pins);
  check();
  // 初回の読み取りだけで別端末の全データを複製しない。
  const dirty = (await pendingIds()).size > 0;
  const changed = own
    ? JSON.stringify(own.posts) !== JSON.stringify(posts) ||
      JSON.stringify(own.articles) !== JSON.stringify(bodies)
    : dirty ||
      posts.some((post) => preferRemote(post, remote.get(post.id))) ||
      hasUnsentArticles(bodies, articles, posts);
  if (changed || pinsChanged) {
    const encoded = await encodeProfileData(p, key, posts, bodies, currentPins);
    check();
    await store.write(file(p), encoded);
    check();
    requireValid((await store.read(file(p))) === encoded);
  }
  check();
  await syncPreferences(appearances, p, key, store, files, check);
  await syncPreferences(searches, p, key, store, files, check);
  check();
  if (dirty) {
    // 確認中に編集したカードを同期待ちから消さない。
    const tx = (await libraryDatabase()).transaction('pending', 'readwrite');
    const store = tx.objectStore('pending');
    await commitWrites(tx, async () => {
      const snapshot = new Map(posts.map((post) => [post.id, post.updatedAt]));
      for (const row of await request(store.getAll())) {
        if (snapshot.get(row.id) === row.updatedAt) store.delete(row.id);
      }
    });
  }
  check();
  const ready = await commitSyncResult(new Date().toISOString(), new Map(), articleStamp);
  if (!ready) throw new Error('Profile changed during sync');
  return [];
}
