import { domainTag, isSiteTag } from './domain-tags';
import { journalMode, matchesJournal } from './journal-filter';
import { uncheckedTasks } from './markdown';
import type { Favorite, Query } from './types';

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

// 一覧で選んだメモの範囲だけ引き継ぐ。検索語やタグで隣り合う保存を取りこぼさない。
export function nearbySaves(post: Favorite, cards: readonly Favorite[], journal?: Query['journal']) {
  const day = savedDay(post);
  const from = shiftDay(day, -3);
  const to = shiftDay(day, 3);
  const start = Date.parse(from + 'T00:00:00');
  const end = Date.parse(shiftDay(to, 1) + 'T00:00:00');
  const anchor = Date.parse(post.savedAt);
  const mode = journalMode({ journal });
  const nearby: { card: Favorite; distance: number }[] = [];
  for (const card of cards) {
    if (card.id === post.id || !active(card) || !matchesJournal(card, mode)) continue;
    const time = Date.parse(card.savedAt);
    if (time >= start && time < end) nearby.push({ card, distance: Math.abs(time - anchor) });
  }
  nearby.sort((a, b) => a.distance - b.distance || byNewest(a.card, b.card));
  return { from, to, cards: nearby.map((item) => item.card) };
}

function tagTrends(current: Favorite[], previous: Favorite[]) {
  const counts = new Map<string, { name: string; count: number; previous: number }>();
  for (const cards of [current, previous]) {
    for (const post of cards) {
      if (!post.tags.length) continue;
      const domain = domainTag(post.url);
      for (const tag of new Set(post.tags)) {
        if (isSiteTag(tag, domain)) continue;
        const item = counts.get(tag) ?? { name: tag, count: 0, previous: 0 };
        if (cards === current) item.count++;
        else item.previous++;
        counts.set(tag, item);
      }
    }
  }
  return Array.from(counts.values()).sort(
    (a, b) => b.count - a.count || b.previous - a.previous || a.name.localeCompare(b.name),
  );
}

export const reviewDays = [7, 30, 365] as const;
export type ReviewDays = (typeof reviewDays)[number];

export function reviewPeriod(recent: readonly Favorite[], day: string, days: ReviewDays, withTags = true) {
  const from = shiftDay(day, 1 - days);
  const prior = shiftDay(from, -days);
  const current: Favorite[] = [];
  const previous: Favorite[] = [];
  for (const post of recent) {
    if (!active(post)) continue;
    const date = savedDay(post);
    if (date < prior || date > day) continue;
    (date < from ? previous : current).push(post);
  }
  const tags = withTags ? tagTrends(current, previous) : [];
  return { from, prior, current, previous, tags };
}

// 古い順の奇数・偶数番目を日替わりにする。新たに1週間経った候補は末尾に加わるので、
// 6枚以上なら前日の3枚を避けられる。手動の送り位置はボード内だけで持つ。
function discoveryDeck(older: Favorite[], day: string) {
  const date = Math.floor(Date.parse(day + 'T00:00:00Z') / 86400000);
  const groups: Favorite[][] = [[], []];
  for (let i = 0; i < older.length; i++) groups[Math.abs(date + i) % 2].push(older[older.length - i - 1]);
  const deck: Favorite[] = [];
  for (const group of groups) {
    const start = (Math.floor(Math.abs(date) / 2) * 3) % group.length;
    for (let i = 0; i < group.length; i++) deck.push(group[(start + i) % group.length]);
  }
  return (batch: number) =>
    Array.from({ length: Math.min(3, deck.length) }, (_, i) => deck[(batch * 3 + i) % deck.length]);
}
export function dailyModel(
  posts: readonly Favorite[],
  day = localDay(),
  sections: readonly DailySection[] = dailySections,
) {
  // 新しいタブは許可された集計だけを要求する。特に、未完了欄を使わない場合は本文解析を省く。
  const requested = new Set(sections);
  const needsDates = requested.has('discover') || requested.has('calendar');
  const recent = posts.filter(active).sort(byNewest);
  const journals: Favorite[] = [],
    later: Favorite[] = [],
    resume: Favorite[] = [],
    reminders: Favorite[] = [];
  const tasks: { post: Favorite; label: string; offset: number }[] = [];
  const older: Favorite[] = [];
  const from = shiftDay(day, -6);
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
    if (requested.has('discover') && date < from) older.push(post);
  }
  const discover = discoveryDeck(older, day);
  const review = reviewPeriod(
    requested.has('week') || requested.has('trends') ? recent : [],
    day,
    7,
    requested.has('trends'),
  );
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
    discover: discover(0),
    nextDiscovery: older.length > 3 ? discover : undefined,
    review,
    week: review.current,
    previousCount: review.previous.length,
    tags: review.tags.filter((tag) => tag.count),
    calendar,
  };
}
