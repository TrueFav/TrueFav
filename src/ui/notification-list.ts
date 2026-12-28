import { cardHeading } from '../lib/card-heading';
import { dailyText } from '../lib/daily-text';
import { uiText } from '../lib/i18n';
import type { NotificationInbox } from '../lib/notification-inbox';
import { button, el, icon } from './elements';
import { notificationAction, notificationButton } from './notification-button';

export const noticeTitle = () => uiText('通知箱', 'Notifications');

export function noticeBell(open: () => void) {
  const bell = notificationButton(
    noticeTitle(),
    (count) => uiText('通知箱、未読{0}件', 'Notifications, {0} unread', count),
    open,
  );
  bell.trigger.id = 'notifications-open';
  return bell;
}

export function noticeHeader(data: NotificationInbox, readAll: () => void) {
  const head = el('div', 'row notification-header');
  const count = data.unread.length;
  head.append(
    el(
      'h3',
      '',
      count ? uiText('未読 {0}件', '{0} unread', count) : uiText('未読はありません', 'All caught up'),
    ),
  );
  if (count) {
    const mark = notificationAction(
      uiText('すべて既読にする', 'Mark all as read'),
      'notification-control',
      readAll,
    );
    mark.id = 'notifications-read';
    head.append(mark);
  }
  return head;
}

// 見出しはカードからその都度取り出す。通知履歴やロック画面に内容を複製しない。
export function reminderList(
  data: NotificationInbox,
  limit: number,
  visit: (item: NotificationInbox['reminders'][number]) => void,
  more: () => void,
  jump: (section: 'later') => void,
  showHint = true,
) {
  const items: HTMLElement[] = [];
  if (data.reminders.length) {
    items.push(el('h3', 'notification-kind', dailyText('reminders')));
    for (const item of data.reminders.slice(0, limit)) {
      const row = notificationAction('', 'notification-card', () => visit(item));
      row.classList.toggle('unread', item.unread);
      row.replaceChildren(
        icon('history'),
        el('span', 'notification-headline', cardHeading(item.card).title),
        el('span', 'notification-meta', item.card.daily!.remind!),
      );
      items.push(row);
    }
    if (data.reminders.length > limit)
      items.push(notificationAction(dailyText('more'), 'quiet notification-more', more));
  } else if (showHint) {
    items.push(
      el(
        'p',
        'help',
        uiText(
          'カードの詳細で「再表示」の日を選ぶと、その日からここに表示します。',
          'Choose a reminder date in card details to see it here when it is due.',
        ),
      ),
    );
  }
  const later = button(dailyText('later'), 'notification-later', () => jump('later'), 'bookmark');
  later.id = 'notifications-later';
  later.append(el('span', 'notification-meta', String(data.later)));
  items.push(later);
  return items;
}
