import { withDomainTag } from './domain-tags';
import { bookmarkId } from './bookmark';
import { commitWrites, request } from './indexed-db';
import { markFirstSave } from './onboarding-store';
import { libraryDatabase } from './profile-context';
import { domainTagsEnabled, notify } from './repository-state';
import { otherSavedLink, prepareSavedLink } from './saved-link-index';
import { saveLocalChange } from './sync-queue';
import type { Bookmark, Favorite } from './types';

async function lookup(page: Bookmark, check: () => void, mode: 'readonly' | 'readwrite') {
  const link = await prepareSavedLink(page.url);
  // 転送先を確認している間に、元のリンクが別の保存経路から届くこともある。
  const original = page.originalShortUrl && {
    id: await bookmarkId(page.originalShortUrl),
    link: await prepareSavedLink(page.originalShortUrl),
  };
  const database = await libraryDatabase();
  check();
  const tx = database.transaction(['posts', 'pending', 'meta'], mode);
  const find = async (id: string, key: typeof link) =>
    (await request<Favorite | undefined>(tx.objectStore('posts').get(id))) ??
    (await otherSavedLink(tx, id, key));
  const old = (await find(page.id, link)) ?? (original ? await find(original.id, original.link) : undefined);
  return { tx, old };
}

// 既存カードの補完に外部通信を使わない。取得中に状況が変わるので書き込み時にも照合する。
export async function existingIncomingLink(page: Bookmark, check: () => void) {
  return (await lookup(page, check, 'readonly')).old;
}

// 共有とSNS取り込みで共通。確認から確定までの間に別タブが保存しても上書きしない。
// 削除記録やゴミ箱も「既存」として返し、呼び出し元で保留またはスキップする。
export async function insertIncomingLink(
  page: Bookmark,
  check: () => void,
  origin: 'feed' | 'personal' = 'feed',
) {
  const { tx, old } = await lookup(page, check, 'readwrite');
  if (old) return old;
  if (await domainTagsEnabled(tx)) page.tags = withDomainTag(page.url, page.tags);
  check();
  await commitWrites(tx, async () => {
    if (origin === 'personal') await markFirstSave(tx);
    check();
    await saveLocalChange(tx, page);
  });
  notify();
}
