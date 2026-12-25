import { dailyModel, localDay } from './daily';
import type { Favorite } from './types';

// 通知箱にはカードや依頼のコピーを作らない。設定を解除したものや
// ゴミ箱に入れたものは、次の集計で既読記録からも外れる。
export interface NoticeHistory {
  read: string[];
  delivered: string[];
}

export function notificationInbox(
  cards: readonly Favorite[],
  requests: readonly string[],
  history: NoticeHistory,
  day = localDay(),
) {
  const scheduled = cards.filter((card) => card.daily?.remind || card.daily?.later);
  const { due, later } = dailyModel(scheduled, day, ['reminders', 'later']);
  const read = new Set(history.read);
  const delivered = new Set(history.delivered);
  // 同じ日の本文修正では通知を繰り返さない。再登録と指定日の変更は新規として扱う。
  const reminders = due.map((card) => {
    const key = JSON.stringify([card.id, card.savedAt, card.daily!.remind]);
    return { card, key, unread: !read.has(key) };
  });
  // 古い既読のカードが多くても、新着が「さらに表示」の内側に隠れないようにする。
  reminders.sort((a, b) => Number(b.unread) - Number(a.unread));
  const ai = [...new Set(requests)].map((fingerprint) => 'ai:' + fingerprint);
  const keys = [...reminders.map((item) => item.key), ...ai];
  const unread = keys.filter((key) => !read.has(key));
  return {
    reminders,
    later: later.length,
    ai,
    keys,
    unread,
    fresh: unread.filter((key) => !delivered.has(key)),
    history: {
      read: keys.filter((key) => read.has(key)),
      delivered: unread.filter((key) => delivered.has(key)),
    },
  };
}
export type NotificationInbox = ReturnType<typeof notificationInbox>;
