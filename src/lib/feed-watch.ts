import { validateSource, type FeedItem, type FeedSource } from '../integrations/social-feed';
import { feedChanges, feedMarkers } from './feed-changes';
import { saveFeedItems } from './feed-cards';
import { feedPreferences } from './feed-preferences';
import { endSession, readFeed, requireMain, type Session, type FeedDevice } from './feed-session';
import { getMeta, setMeta } from './repository-state';

export interface FeedWatch {
  key: string;
  source: FeedSource;
  markers: string[];
  checkedAt: number;
  added: number;
  problem?: 'gap' | 'network';
}

const watchesKey = 'truefav:feed-watches-v1';
const interval = 45 * 60 * 1000;
let pending = Promise.resolve();

// 複数タブで同時に実行しても、解除・セッション更新とカードの確定が交差しないようにする。
// 通信はロックの外で行い、応答後に購読が残っていることを確かめる。
async function exclusive<T>(action: () => Promise<T>): Promise<T> {
  if (globalThis.navigator?.locks) return await navigator.locks.request(watchesKey, action);
  const result = pending.then(action);
  pending = result.then(
    () => {},
    () => {},
  );
  return result;
}

export async function subscriptions() {
  requireMain();
  const data = await getMeta<FeedWatch[]>(watchesKey);
  return Array.isArray(data) ? data : [];
}
const binding = (source: FeedSource) => JSON.stringify(validateSource(source));
function encoded(source: FeedSource, session: Session) {
  return JSON.stringify({ source: binding(source), session });
}
async function unlock(device: FeedDevice, watch: FeedWatch): Promise<Session> {
  const data = JSON.parse(await device.load(watch.key));
  if (data.source !== binding(watch.source) || !data.session?.token) throw Error('Source changed');
  return data.session;
}

export async function followFeed(
  device: FeedDevice,
  input: FeedSource,
  session: Session,
  first: readonly FeedItem[],
) {
  requireMain();
  const source = validateSource(input);
  if (source.site === 'youtube') throw Error('Preview only');
  const markers = (await feedMarkers(first)).slice(0, 40);
  return exclusive(async () => {
    const list = await subscriptions();
    if (list.some((w) => binding(w.source) === binding(source)) || list.length >= 8)
      throw Error('Already subscribed or full');
    const key = crypto.randomUUID();
    const watch = { source, key, markers, checkedAt: Date.now(), added: 0 };
    await device.store(key, encoded(source, session));
    try {
      if (device.periodic && !(await device.periodic(true))) throw Error('Background unavailable');
      requireMain();
      await setMeta(watchesKey, [...list, watch]);
      return watch;
    } catch (error) {
      await device.remove(key);
      if (!list.length) await device.periodic?.(false);
      throw error;
    }
  });
}

export async function unfollowFeed(device: FeedDevice, key: string) {
  const session = await exclusive(async () => {
    const list = await subscriptions();
    const found = list.find((w) => w.key === key);
    if (!found) return;
    const session = await unlock(device, found).catch(() => undefined);
    await device.remove(key);
    const rest = list.filter((w) => w.key !== key);
    await setMeta(watchesKey, rest);
    if (!rest.length) await device.periodic?.(false);
    return session;
  });
  if (session) await endSession(device, session);
}

async function checkFeed(device: FeedDevice, watch: FeedWatch) {
  const { key, source } = watch;
  if (source.site === 'youtube') return 0;
  async function current() {
    const list = await subscriptions();
    const entry = list.find((w) => w.key === key);
    if (!entry || binding(entry.source) !== binding(source)) throw Error('Disconnected');
    return { entry, list };
  }
  try {
    await current();
    const session = await unlock(device, watch);
    const renewed = (value: Session) =>
      exclusive(async () => {
        await current();
        await device.store(key, encoded(source, value));
      });
    const guarded: FeedDevice = {
      ...device,
      send: async (request) => {
        await current();
        return device.send(request);
      },
    };
    const delta = await feedChanges(watch.markers, (cursor) =>
      readFeed(guarded, source, session, cursor, renewed),
    );
    const { tags } = await feedPreferences();
    let added = 0;
    if (delta)
      for (const item of [...delta.items].reverse()) {
        added += await exclusive(async () => {
          await current();
          return saveFeedItems(source, [item], tags[source.site] ?? []);
        });
      }
    await exclusive(async () => {
      const { list, entry } = await current();
      if (delta) entry.markers = delta.markers;
      entry.problem = delta ? undefined : 'gap';
      entry.added = added;
      entry.checkedAt = Date.now();
      await setMeta(watchesKey, list);
    });
    return added;
  } catch {
    await exclusive(async () => {
      const list = await subscriptions();
      const entry = list.find((w) => w.key === key);
      if (!entry) return;
      entry.checkedAt = Date.now();
      entry.problem = 'network';
      await setMeta(watchesKey, list);
    });
    return 0;
  }
}

let checking = false;
export async function pollFeeds(device: FeedDevice, onlyKey?: string) {
  requireMain();
  async function run() {
    let count = 0;
    for (const entry of await subscriptions()) {
      if (
        onlyKey ? entry.key !== onlyKey : entry.problem === 'gap' || Date.now() - entry.checkedAt < interval
      )
        continue;
      count += await checkFeed(device, entry);
    }
    return count;
  }
  if (globalThis.navigator?.locks)
    return await navigator.locks.request(watchesKey + '-poll', { ifAvailable: true }, (lock) =>
      lock ? run() : Promise.resolve(0),
    );
  if (checking) return 0;
  checking = true;
  try {
    return await run();
  } finally {
    checking = false;
  }
}

// Androidの定期実行はJobSchedulerに任せる。前面への復帰時は最終確認からの経過時間で判断。
export function startFeedChecks(device: FeedDevice, refresh: () => Promise<unknown>) {
  async function check() {
    if (document.visibilityState !== 'visible') return;
    if (device.periodic && (await subscriptions()).length) await device.periodic();
    if (await pollFeeds(device)) await refresh();
  }
  const tick = () => void check().catch(() => {});
  document.addEventListener('visibilitychange', tick);
  if (!device.periodic) window.setInterval(tick, 15 * 60 * 1000);
  tick();
}
