import { bookmarkId } from './bookmark';
import { request } from './indexed-db';
import { scanRecords } from './record-scan';
import { savedLinkKey } from './saved-link';
import type { Favorite } from './types';

export const savedLinkPrefix = 'saved-link:';
export const savedLinkReady = savedLinkPrefix + 'v1-ready';

// 検索候補を絞るだけの番号。URL自体をmetaに複製せず、衝突時は必ず実カードで照合する。
function bucket(key: string) {
  let value = 0;
  for (let i = 0; i < key.length; i++) value = (Math.imul(value, 31) + key.charCodeAt(i)) | 0;
  return savedLinkPrefix + value + ':';
}

// 通常のURLとXの自動保存は既存の主キーで引けるので、別表記のブックマークだけを索引に持つ。
export function indexSavedLink(tx: IDBTransaction, post: Favorite, remove = false) {
  if (post.kind !== 'bookmark' || post.deletedAt) return;
  const key = savedLinkKey(post.url);
  function change(alias: string) {
    if (!alias || alias === post.url) return;
    const meta = tx.objectStore('meta');
    const entry = bucket(alias) + post.id;
    if (remove) meta.delete(entry);
    else meta.put(true, entry);
  }
  change(key);
  if (post.originalShortUrl) change(savedLinkKey(post.originalShortUrl));
}

// ハッシュ計算を待つとIDBが閉じるので、標準URL側のIDは先に計算する。
export async function prepareSavedLink(url: string) {
  const key = savedLinkKey(url);
  const direct =
    !key || key === url ? undefined : key.startsWith('x:') ? key.slice(2) : await bookmarkId(key);
  return { key, direct };
}

// 直接のID照合で見つからなかった新規分だけ、書き込みと同じトランザクションで確認する。
export async function otherSavedLink(
  tx: IDBTransaction,
  id: string,
  { key, direct }: Awaited<ReturnType<typeof prepareSavedLink>>,
) {
  if (!key) return;
  const meta = tx.objectStore('meta');
  const posts = tx.objectStore('posts');
  let hit: Favorite | undefined;
  const check = (post?: Favorite) => {
    if (!post || post.deletedAt || post.id === id || (hit && !hit.trashedAt)) return;
    if (savedLinkKey(post.url) === key) hit = post;
    else if (post.kind === 'bookmark' && post.originalShortUrl && savedLinkKey(post.originalShortUrl) === key)
      hit = post;
  };

  if (!(await request(meta.get(savedLinkReady)))) {
    // 旧版からの初回だけ。確認画面の下書きでは読み取りに留める。
    if (tx.mode === 'readonly') {
      await scanRecords(posts, check);
      return hit;
    }
    await scanRecords(posts, (post) => indexSavedLink(tx, post));
    meta.put(true, savedLinkReady);
  }

  const prefix = bucket(key);
  const entries = await request(meta.getAllKeys(IDBKeyRange.bound(prefix, prefix + '\uffff')));
  const ids = entries.map((entry) => String(entry).slice(prefix.length));
  if (direct && direct !== id) ids.unshift(direct);
  for (const other of ids) {
    check(await request<Favorite | undefined>(posts.get(other)));
    if (hit && !hit.trashedAt) break;
  }
  return hit;
}
