import type { NotificationInbox } from '../lib/notification-inbox';
import type { NoticeIssue } from '../lib/notification-issues';
import { notificationAction } from './notification-button';

export function notificationRows(
  data: NotificationInbox,
  open: (target: NoticeIssue['target'], key: string) => void,
) {
  return data.issues.map(({ text, unread, target, key, kind }) => {
    const row = notificationAction(text, 'notification-card notification-issue', () => open(target, key));
    row.dataset.issue = kind;
    row.classList.toggle('unread', unread);
    return row;
  });
}
