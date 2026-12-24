import { elapsedBackupDays } from '../lib/backup-age';
import { currentLanguage, uiText } from '../lib/i18n';

export function backupStamp(time: number, short = true) {
  const date = new Date(time).toLocaleString(
    currentLanguage(),
    short ? { dateStyle: 'medium', timeStyle: 'short' } : undefined,
  );
  const days = elapsedBackupDays(time);
  if (days === undefined) return date;
  const age = days
    ? new Intl.RelativeTimeFormat(currentLanguage(), { numeric: 'always' }).format(-days, 'day')
    : uiText('24時間以内', 'Within 24 hours');
  return date + ' · ' + age;
}
