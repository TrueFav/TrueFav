// 日付だけの記録は、タイムゾーンを変えても同じ日付で表示できるようにする。
// 時差の指定がなければ現地の時刻を保ち、2月30日など自動で翌月に繰り越される日付は除く。
export function publicationDate(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 64) return;
  const match =
    /^(\d{4}-\d{2}-\d{2})(?:[T ]((?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(
      value.trim(),
    );
  if (!match) return;

  const [, day, clock, zone] = match;
  const date = new Date(day);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) return;
  if (!clock) return day;

  const local = day + 'T' + clock;
  if (!zone) return local;
  const time = new Date(local + zone);
  if (Number.isFinite(time.getTime())) return time.toISOString();
}

// 公開日時の候補を優先順に調べ、年月日がそろった最初の値を使う。
// 「3日前」のような相対表示や、年がない日付、単なる数値からは日時を推測しない。
export function firstPublication(values?: Iterable<string | null | undefined>) {
  if (!values) return;

  for (const raw of values) {
    if (typeof raw !== 'string' || raw.length > 100) continue;
    const value = raw.trim();
    const iso = publicationDate(value);
    if (iso) return iso;

    const label = value
      .replace(/^(?:投稿日時|公開日時|公開日|投稿日|配信日|公開|投稿|·)\s*[：:]?\s*/, '')
      .replace(/\s*(?:に)?(?:投稿|公開|配信)(?:されました)?$/, '')
      .trim();
    const local =
      /^(\d{4})[年/.-]\s*(\d{1,2})[月/.-]\s*(\d{1,2})日?(?:\s*[（(][月火水木金土日][）)])?(?:[\sT]+(\d{1,2}):(\d{2}(?::\d{2})?))?$/.exec(
        label,
      );
    if (local) {
      const [, year, month, day, hour, minutes] = local;
      const date = publicationDate(
        year +
          '-' +
          month.padStart(2, '0') +
          '-' +
          day.padStart(2, '0') +
          (hour ? 'T' + hour.padStart(2, '0') + ':' + minutes : ''),
      );
      if (date) return date;
    }

    const english = /^([a-z]{3,9}) (\d{1,2})(?:st|nd|rd|th)?, (\d{4})$/i.exec(label);
    if (english) {
      const month =
        [
          'january',
          'february',
          'march',
          'april',
          'may',
          'june',
          'july',
          'august',
          'september',
          'october',
          'november',
          'december',
        ].findIndex((m) => m === english[1].toLowerCase() || m.slice(0, 3) === english[1].toLowerCase()) + 1;
      const date = publicationDate(
        english[3] + '-' + String(month).padStart(2, '0') + '-' + english[2].padStart(2, '0'),
      );
      if (date) return date;
    }
  }
}
