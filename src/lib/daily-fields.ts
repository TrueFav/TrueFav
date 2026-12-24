import { publicationDate } from './publication';
import type { DailyFields } from './types';

// 日誌とリマインダーは端末の暦日。UTC へ変換して日付をずらさない。
export function validDay(day: unknown): day is string {
  return typeof day === 'string' && day.length === 10 && publicationDate(day) === day;
}

export function sameDaily(a?: DailyFields, b?: DailyFields) {
  return (
    a?.journal === b?.journal && a?.later === b?.later && a?.remind === b?.remind && a?.resume === b?.resume
  );
}

// 不明な追加項目はカードの読み込みを妨げない。追記先として扱えるのは単独メモだけ。
export function readDaily(value: unknown, note: boolean): DailyFields | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const { journal, later, remind, resume } = value as Record<string, unknown>;
  const fields: DailyFields = {};
  if (note && validDay(journal)) fields.journal = journal;
  if (later === true) fields.later = true;
  if (validDay(remind)) fields.remind = remind;
  if (typeof resume === 'string' && resume.endsWith('Z')) {
    const stamp = publicationDate(resume);
    if (stamp) fields.resume = stamp;
  }
  if (Object.keys(fields).length) return fields;
}
