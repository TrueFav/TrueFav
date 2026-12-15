import { hasPostAuthor } from '../lib/social';
import { currentLanguage, uiText } from '../lib/i18n';
import type { Favorite } from '../lib/types';
import { el } from './elements';

export function dateLabel(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(currentLanguage(), { month: 'short', day: 'numeric' }).format(date)
    : '';
}

// 末尾に Z があるUTC日時だけを端末の時刻に直す。日付だけの場合や時差の指定がない場合は原文を保つ。
export function localMinute(value?: string | null): string {
  if (!value) return '';
  if (!value.endsWith('Z')) return value.slice(0, 16);

  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function dateTimeLabel(value: string): string {
  return localMinute(value).replaceAll('-', '/').replace('T', ' ');
}

export function publicationTime(item: Favorite): HTMLTimeElement | undefined {
  if (!item.postedAt) return;

  const label =
    item.kind === 'bookmark' && !hasPostAuthor(item.social?.network)
      ? uiText('公開', 'Published')
      : uiText('投稿', 'Posted');

  const time = el(
    'time',
    'publication-date',
    currentLanguage() === 'en'
      ? label + ' ' + dateTimeLabel(item.postedAt)
      : dateTimeLabel(item.postedAt) + ' ' + label,
  );
  time.dateTime = item.postedAt;
  return time;
}
