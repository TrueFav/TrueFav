import type { Settings } from './types';
import { isCredentialKey, protectCredential, readCredential } from './credential-store';
import { webext } from './extension';
import { commitWrites, request } from './indexed-db';
import type { LocalEdits } from './library-edits';
import { inProfile, libraryDatabase as db } from './profile-context';

// posts はカード、pending は同期待ちの版、meta は記事本文や端末ごとの設定を持つ。
// 変更通知は同じ画面の購読者と、別タブの購読者にそれぞれ一度だけ届ける。
type Listener = (edits?: LocalEdits, received?: boolean) => void;
const listeners = new Set<Listener>();
const channel =
  typeof BroadcastChannel !== 'undefined' &&
  (typeof window !== 'undefined' || typeof webext() !== 'undefined')
    ? new BroadcastChannel('truefav-changes')
    : undefined;
// 別タブには更新があったことだけを伝え、カードやメモは送らない。
channel?.addEventListener('message', () => {
  if (!inProfile()) notifyListeners();
});

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyListeners(edits?: LocalEdits, received?: boolean) {
  for (const listener of listeners) listener(edits, received);
}

export function notify(edits?: LocalEdits, received?: boolean) {
  notifyListeners(edits, received);
  if (!inProfile()) notifyMainTabs();
}

// 他のプロファイルからメインにコピーした場合は、その画面の購読者を起こさない。
export function notifyMainTabs() {
  channel?.postMessage('changed');
}

// 引き継ぎ専用タブは同期を起動せず、照合と端末内の整理を同じトランザクションで行う。
export async function handoffTransaction(mode: IDBTransactionMode) {
  return (await db()).transaction(['posts', 'pending', 'meta'], mode);
}

export const prefixRange = (prefix: string) => IDBKeyRange.bound(prefix, prefix + '\uffff');

// 保存した検索条件などを、別のタブからの変更を上書きせず読み書きする。
export async function metaTransaction() {
  return (await db()).transaction('meta', 'readwrite');
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  if (isCredentialKey(key)) return (await readCredential<T>(await db(), key)).value;
  const store = (await db()).transaction('meta').objectStore('meta');
  return request(store.get(key));
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  if (isCredentialKey(key)) value = await protectCredential(key, value);
  const tx = (await db()).transaction('meta', 'readwrite');
  await commitWrites(tx, () => {
    tx.objectStore('meta').put(value, key);
  });
}

// カードを作成する取引の中で、直近の保存元サイトの設定を確認する。
export async function domainTagsEnabled(tx: IDBTransaction) {
  const settings = await request<Settings | undefined>(tx.objectStore('meta').get('settings'));
  return settings?.domainTags !== false;
}
