import { domainTag, isSiteTag } from './domain-tags';
import { uncheckedTasks } from './markdown';
import type { Favorite } from './types';

export const dailySections = [
  'journal',
  'later',
  'resume',
  'tasks',
  'reminders',
  'discover',
  'calendar',
  'trends',
  'week',
] as const;
export type DailySection = (typeof dailySections)[number];

export function localDay(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

// 日付指定は端末の暦日。夏時間をまたぐ日付計算に経過ミリ秒を使わない。
export function shiftDay(day: string, offset: number) {
  const date = new Date(day + 'T12:00:00');
  date.setDate(date.getDate() + offset);
  return localDay(date);
}
export function savedDay(post: Favorite) {
  return localDay(new Date(post.savedAt));
}
function active(post: Favorite) {
  return !post.trashedAt && !post.deletedAt && !post.purged;
}
export function dailyCounts(posts: readonly Favorite[], day = localDay()) {
  let due = 0,
    later = 0;
  for (const post of posts) {
    if (!post.daily || !active(post)) continue;
    if (post.daily.remind && post.daily.remind <= day) due++;
    if (post.daily.later) later++;
  }
  return { due, later };
}
function byNewest(a: Favorite, b: Favorite) {
  if (a.savedAt === b.savedAt) return a.id === b.id ? 0 : a.id < b.id ? -1 : 1;
  return a.savedAt > b.savedAt ? -1 : 1;
}

function tagTrends(week: Favorite[], previous: Favorite[]) {
  const counts = new Map<string, { name: string; count: number; previous: number }>();
  for (const cards of [week, previous]) {
    for (const post of cards) {
      if (!post.tags.length) continue;
      const domain = domainTag(post.url);
      for (const tag of new Set(post.tags)) {
        if (isSiteTag(tag, domain)) continue;
        if (cards === week) {
          const item = counts.get(tag) ?? { name: tag, count: 0, previous: 0 };
          item.count++;
          counts.set(tag, item);
        } else {
          const item = counts.get(tag);
          if (item) item.previous++;
        }
      }
    }
  }
  return Array.from(counts.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

// 1週間以上前の候補を毎日ずらす。ランダムにすると同じ日に開き直しただけで変わってしまう。
function rediscover(older: Favorite[], day: string) {
  if (!older.length) return [];
  const start = Math.floor(Date.parse(day + 'T00:00:00Z') / 86400000) % older.length;
  return Array.from(
    { length: Math.min(3, older.length) },
    (_, i) => older[(start + i + older.length) % older.length],
  );
}
export function dailyModel(
  posts: readonly Favorite[],
  day = localDay(),
  sections: readonly DailySection[] = dailySections,
) {
  // 新しいタブは許可された集計だけを要求する。特に、未完了欄を使わない場合は本文解析を省く。
  const requested = new Set(sections);
  const needsDates =
    requested.has('week') ||
    requested.has('discover') ||
    requested.has('calendar') ||
    requested.has('trends');
  const recent = posts.filter(active).sort(byNewest);
  const journals: Favorite[] = [],
    later: Favorite[] = [],
    resume: Favorite[] = [],
    reminders: Favorite[] = [];
  const tasks: { post: Favorite; label: string; offset: number }[] = [];
  const week: Favorite[] = [],
    previous: Favorite[] = [],
    older: Favorite[] = [];
  const from = shiftDay(day, -6),
    prior = shiftDay(day, -13);
  const calendar = new Map<string, Favorite[]>();
  for (const post of recent) {
    const flags = post.daily;
    if (flags?.journal) journals.push(post);
    if (flags?.later) later.push(post);
    if (flags?.resume) resume.push(post);
    if (flags?.remind) reminders.push(post);
    if (requested.has('tasks') && post.memo?.includes('[ ]')) {
      for (const task of uncheckedTasks(post.memo)) tasks.push({ post, ...task });
    }
    if (!needsDates) continue;
    const date = savedDay(post);
    if (requested.has('calendar')) {
      const group = calendar.get(date);
      if (group) group.push(post);
      else calendar.set(date, [post]);
    }
    if (date > day) continue;
    if (date >= from) week.push(post);
    else {
      if (date >= prior) previous.push(post);
      older.push(post);
    }
  }
  resume.sort((a, b) => b.daily!.resume!.localeCompare(a.daily!.resume!));
  reminders.sort((a, b) => a.daily!.remind!.localeCompare(b.daily!.remind!));
  journals.sort((a, b) => b.daily!.journal!.localeCompare(a.daily!.journal!));
  return {
    journal: journals.find((p) => p.daily?.journal === day),
    journals,
    later,
    resume,
    recent,
    tasks,
    due: reminders.filter((p) => p.daily!.remind! <= day),
    upcoming: reminders.filter((p) => p.daily!.remind! > day),
    discover: rediscover(older, day),
    week,
    previousCount: previous.length,
    tags: requested.has('trends') ? tagTrends(week, previous) : [],
    calendar,
  };
}
