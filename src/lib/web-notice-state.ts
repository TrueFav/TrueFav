import { commitWrites, request } from './indexed-db';
import { notificationInbox, type NoticeHistory } from './notification-inbox';
import { loadNotificationIssues } from './notification-issues';
import { metaTransaction } from './repository-state';
import type { Favorite } from './types';

// Web版・拡張版はOSへの配信を行わない。既読の識別子だけをこの一覧の端末内に置く。
const readKey = 'web-notification-read';

export async function webNoticeState(
  cards: readonly Favorite[],
  options: { syncError: boolean; includeAI: boolean },
  mark: readonly string[] = [],
) {
  const issues = await loadNotificationIssues(options);
  // 同じ一覧を別タブで開いている場合にも、相手の既読分を失わないようにする。
  const tx = await metaTransaction();
  const store = tx.objectStore('meta');
  const previous = (await request<string[] | undefined>(store.get(readKey))) ?? [];
  const history: NoticeHistory = { read: [...previous, ...mark], delivered: [] };
  const data = notificationInbox(cards, [], history, undefined, issues);
  const read = data.history.read;
  // 解決した問題の既読記録は残さない。再発時は新しい通知として扱う。
  if (previous.length !== read.length || previous.some((key, i) => key !== read[i])) {
    await commitWrites(tx, () => {
      store.put(read, readKey);
    });
  }
  return data;
}
