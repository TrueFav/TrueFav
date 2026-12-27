import { cardHeading } from '../lib/card-heading';
import type { DailySection } from '../lib/daily';
import { dailyText as t, periodLabel } from '../lib/daily-text';
import type { Favorite } from '../lib/types';
import type { Model } from './daily-review';
import { button, el, type IconName } from './elements';

// ボードは既存の集計への入口。同期データやウィジェットの項目には追加しない。
type Entrance = 'journal' | 'board';
export type DailyPage = DailySection | 'board';
export function dailyTitle(page: DailyPage = 'journal') {
  return t(page === 'journal' ? 'journal' : 'board');
}

export function dailyLaunchers(open: (page: Entrance) => void) {
  const item = el('div', 'daily-launchers');
  const journal = button(t('journal'), 'daily-open', () => open('journal'), 'memo');
  const board = button(t('board'), 'board-open', () => open('board'), 'grid');
  const badge = el('span', 'nav-count daily-due');
  badge.hidden = true;
  board.append(badge);
  for (const entry of [journal, board]) entry.setAttribute('aria-haspopup', 'dialog');
  item.append(journal, board);

  function update(due: number) {
    badge.hidden = !due;
    badge.textContent = due > 99 ? '99+' : due ? String(due) : '';
    board.setAttribute('aria-label', due ? [t('board'), t('reminders'), due].join(' · ') : t('board'));
  }
  return { item, update };
}

type Panel = Exclude<DailySection, 'journal'>;
const panels: Record<Panel, IconName> = {
  tasks: 'check',
  reminders: 'history',
  later: 'bookmark',
  resume: 'play',
  discover: 'sparkle',
  calendar: 'grid',
  trends: 'tag',
  week: 'text',
};

// 概要と各一覧は同じ集計を使う。概要だけで再発見の画像を読み込むことはない。
function summary(model: Model, day: string): Record<Panel, [number, string]> {
  const first = (cards: Favorite[]) => (cards.length ? cardHeading(cards[0]).title : '');
  const upcoming = model.upcoming.length ? ' · ' + t('upcoming') + ' ' + model.upcoming.length : '';
  return {
    tasks: [model.tasks.length, model.tasks[0]?.label ?? ''],
    reminders: [model.due.length, t('due') + upcoming],
    later: [model.later.length, first(model.later)],
    resume: [model.resume.length, first(model.resume)],
    discover: [model.discover.length, first(model.discover)],
    calendar: [model.calendar.get(day)?.length ?? 0, t('savedToday')],
    trends: [model.tags.length, model.tags[0]?.name ?? periodLabel(7)],
    week: [model.week.length, t('savedWeek')],
  };
}

export function dailyNavigation(select: (page: DailyPage) => void) {
  const heading = el('div', 'daily-heading');
  const date = el('span');
  const switcher = button('', 'daily-chip daily-switch');
  heading.append(date, switcher);
  const nav = el('nav', 'daily-nav');
  nav.setAttribute('aria-label', t('board'));
  const overview = button(t('board'), 'daily-chip', () => select('board'), 'grid');
  overview.dataset.section = 'board';
  nav.append(overview);
  const entries = (Object.keys(panels) as Panel[]).map((key) => {
    const tile = button(t(key === 'week' ? 'recap' : key), 'daily-chip', () => select(key), panels[key]);
    tile.dataset.section = key;
    const count = el('strong', 'daily-total');
    const hint = el('small');
    tile.append(count, hint);
    nav.append(tile);
    return { key, tile, count, hint };
  });

  function update(page: DailyPage, label: string, model: Model, day: string) {
    const journal = page === 'journal';
    const destination = journal ? 'board' : 'journal';
    date.textContent = label;
    switcher.dataset.section = destination;
    switcher.querySelector('span')!.textContent = t(destination);
    switcher.onclick = () => select(destination);
    nav.hidden = journal;
    if (journal) return;
    const board = page === 'board';
    nav.classList.toggle('daily-overview', board);
    overview.hidden = board;
    const values = summary(model, day);
    for (const { key, tile, count, hint } of entries) {
      const [total, preview] = values[key];
      if (board) tile.removeAttribute('aria-pressed');
      else tile.setAttribute('aria-pressed', String(page === key));
      count.textContent = String(total);
      count.hidden = !board && !(total && ['tasks', 'later', 'reminders'].includes(key));
      hint.hidden = !board;
      hint.textContent = preview || (total ? t(key) : t('none'));
    }
  }
  return { heading, nav, update };
}
