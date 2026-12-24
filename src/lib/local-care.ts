import { readableArticleIds } from './article-store';
import { attachmentSummary } from './attachment-summary';
import { fileRecords } from './backup-record';
import { request } from './indexed-db';
import { listDrafts } from './memo-drafts';
import { isNoteUrl } from './note-url';
import { inProfile, libraryDatabase } from './profile-context';
import { profiles } from './profiles';
import { readingCopyPrefix, readingInventory, type ReadingInfo } from './reading-copy';
import { backupState } from './recovery-store';
import type { SyncState } from './sync-progress';
import { pendingCounts } from './sync-queue';
import type { Favorite } from './types';

// 開いている一覧だけを調べる。ほかのプロファイルは開かず、設定の集計だけを返す。
export async function deviceCheck(state: SyncState) {
  const connected = state.status === 'connected' || (state.status === 'error' && !!state.lastSynced);
  const count = async (prefix: string) => {
    const store = (await libraryDatabase()).transaction('meta').objectStore('meta');
    return request(store.count(IDBKeyRange.bound(prefix, prefix + '\uffff')));
  };
  const [drafts, copies, originals, files, local, pending, others] = await Promise.all([
    listDrafts(),
    count(readingCopyPrefix),
    count('local-file:'),
    fileRecords(),
    backupState(),
    connected ? pendingCounts() : undefined,
    inProfile() ? undefined : profiles(),
  ]);
  return {
    drafts: drafts.length,
    copies,
    originals,
    file: files.receipt?.at,
    started: files.download,
    auto: local.history[0]?.at,
    pending,
    unsyncedProfiles: others?.filter((row) => !row.enabled).length,
  };
}

export interface OfflineCard {
  card: Favorite;
  copy?: ReadingInfo;
  article: boolean;
  image: boolean;
  note: boolean;
  post: boolean;
}

// URLや配信元のプレビューは単独ではオフライン閲覧の根拠にしない。
export async function offlineCards(cards: readonly Favorite[]) {
  const [articles, copies] = await Promise.all([readableArticleIds(), readingInventory(cards)]);
  const rows: OfflineCard[] = [];
  for (const card of cards) {
    if (card.trashedAt || card.deletedAt || card.purged) continue;
    const copy = copies.get(card.id);
    const article = articles.has(card.id) || !!copy?.article;
    const image = !!attachmentSummary(card) || !!copy?.image;
    const note = isNoteUrl(card.url) || !!card.memo?.trim();
    const post = !!card.text?.trim();
    if (article || image || note || post) rows.push({ card, copy, article, image, note, post });
  }
  return rows;
}
