import { attachmentSummary } from '../lib/attachment-summary';
import { imageSrc } from '../lib/attachments';
import { cardHeading, cardSource } from '../lib/card-heading';
import { localDay, shiftDay, savedDay, type dailyModel } from '../lib/daily';
import { dailyText as t } from '../lib/daily-text';
import { cacheTarget } from '../lib/file-cache';
import { currentLanguage } from '../lib/i18n';
import { inProfile } from '../lib/profile-context';
import { loadAttachments } from '../lib/repository';
import type { Favorite } from '../lib/types';
import { button, el } from './elements';
import { addFileThumbnail, releaseFileThumbnails } from './file-preview';

export type Model = ReturnType<typeof dailyModel>;
type Open = (post: Favorite) => void;
export function dayLabel(day: string) {
  return new Date(day + 'T12:00:00').toLocaleDateString(currentLanguage(), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    weekday: 'short',
  });
}

export function cardButton(post: Favorite, open: Open) {
  const heading = cardHeading(post);
  const entry = button(heading.title, 'daily-card', () => open(post));
  const stamp = post.daily?.journal ?? savedDay(post);
  entry.append(el('small', '', [cardSource(post, heading), stamp].join(' · ')));
  return entry;
}

export type DailyThumbnail = (host: HTMLElement, post: Favorite) => void | (() => void);

// 添付から表紙の指定を外した場合は、先頭の画像や外部の候補に置き換えない。
function showCover(host: HTMLElement, post: Favorite, thumbnail: DailyThumbnail) {
  const attached = attachmentSummary(post);
  if (attached) {
    if (attached.cover === undefined) return;
    void loadAttachments(post)
      .then(({ images, cover }) => {
        if (!host.isConnected || cover === undefined || !images[cover]) return;
        const img = el('img');
        img.alt = '';
        img.decoding = 'async';
        img.onerror = () => host.remove();
        img.src = imageSrc(images[cover]);
        host.append(img);
      })
      .catch(() => host.remove());
    return;
  }
  if (post.kind === 'bookmark' && cacheTarget(post)) {
    if (!inProfile()) {
      host.classList.add('file-card');
      addFileThumbnail(host, post);
    }
    return;
  }
  return thumbnail(host, post);
}

export function discoveryRows(posts: Favorite[], open: Open, thumbnail: DailyThumbnail) {
  const release: Array<() => void> = [];
  const pending = new Map<Element, Favorite>();
  const observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const post = pending.get(target);
      if (!post || !isIntersecting || !target.isConnected) continue;
      pending.delete(target);
      observer.unobserve(target);
      const host = el('span', 'daily-cover');
      target.prepend(host);
      const dispose = showCover(host, post, thumbnail);
      if (dispose) release.push(dispose);
    }
  });
  const list = rows(posts, (post) => {
    const entry = cardButton(post, open);
    pending.set(entry, post);
    observer.observe(entry);
    return entry;
  });
  function dispose() {
    observer.disconnect();
    pending.clear();
    releaseFileThumbnails(list);
    for (const stop of release) stop();
    list.remove();
  }
  return { list, dispose };
}

// 長いリストは小分けに描画する。省略したカードも絞り込みなしで開ける。
export function rows<T>(items: T[], render: (item: T) => HTMLElement) {
  const list = el('div', 'daily-list');
  if (!items.length) list.append(el('p', 'daily-help', t('empty')));
  let pos = 0;
  function more() {
    for (const item of items.slice(pos, pos + 20)) list.append(render(item));
    pos += 20;
    if (pos < items.length)
      list.append(
        button(t('more'), 'daily-chip', () => {
          list.lastElementChild?.remove();
          more();
        }),
      );
  }
  more();
  return list;
}

export function savedCalendar(
  model: Model,
  today: string,
  open: Open,
  selected: string,
  select: (day: string) => void,
) {
  const root = el('div', 'daily-calendar');
  function show(day: string) {
    const date = new Date(day + 'T12:00:00');
    const first = day.slice(0, 8) + '01';
    const nextDate = new Date(first + 'T12:00:00');
    nextDate.setMonth(nextDate.getMonth() + 1);
    const next = localDay(nextDate);
    const last = shiftDay(next, -1);
    const heading = el('div', 'daily-month');
    const month = date.toLocaleDateString(currentLanguage(), { year: 'numeric', month: 'long' });
    const arrow = (target: string, direction: 'back' | 'forward') => {
      const b = button(direction === 'back' ? '‹' : '›', 'daily-chip', () => show(target));
      b.setAttribute('aria-label', t(direction));
      b.disabled = direction === 'forward' && target > today;
      return b;
    };
    heading.append(arrow(shiftDay(first, -1), 'back'), el('strong', '', month), arrow(next, 'forward'));
    const grid = el('div', 'daily-grid');
    const sunday = shiftDay(first, -new Date(first + 'T12:00:00').getDay());
    for (let i = 0; i < 7; i++) {
      const weekday = new Date(shiftDay(sunday, i) + 'T12:00:00').toLocaleDateString(currentLanguage(), {
        weekday: 'narrow',
      });
      grid.append(el('small', '', weekday));
    }
    const list = el('div');
    function pick(target: string) {
      select(target);
      for (const b of grid.querySelectorAll<HTMLButtonElement>('button'))
        b.setAttribute('aria-pressed', String(b.value === target));
      list.replaceChildren(
        el('h4', '', dayLabel(target)),
        rows(model.calendar.get(target) ?? [], (p) => cardButton(p, open)),
      );
    }
    for (let d = first; d <= last; d = shiftDay(d, 1)) {
      const b = button(String(Number(d.slice(-2))), 'daily-day', () => pick(d));
      b.value = d;
      const count = model.calendar.get(d)?.length ?? 0;
      if (d === first) b.style.gridColumnStart = String(new Date(first + 'T12:00:00').getDay() + 1);
      if (d === today) b.setAttribute('aria-current', 'date');
      b.setAttribute('aria-label', dayLabel(d) + ' · ' + t('count') + ' ' + count);
      b.append(el('small', '', count ? String(count) : ''));
      grid.append(b);
    }
    root.replaceChildren(heading, grid, list);
    pick(day);
  }
  show(selected);
  return root;
}

function breakdown(model: Model) {
  const stats = el('div', 'daily-stats');
  for (const [label, value] of [
    [t('range'), model.week.length],
    [t('prior'), model.previousCount],
  ] as const) {
    const cell = el('div');
    cell.append(el('strong', '', value.toLocaleString()), el('small', '', label));
    stats.append(cell);
  }
  return stats;
}

export function weeklyReview(model: Model, day: string, open: Open, trends: boolean) {
  const root = el('div', 'daily-review');
  root.append(el('p', 'daily-help', shiftDay(day, -6) + ' – ' + day), breakdown(model));
  if (trends) {
    root.append(
      rows(model.tags, ({ name, count, previous }) => {
        const item = el('details', 'daily-trend');
        const head = el('summary');
        const label = el('span', '', '#' + name);
        const change = count - previous;
        const meter = el('meter');
        meter.min = 0;
        meter.max = model.tags[0].count;
        meter.value = count;
        meter.setAttribute('aria-label', t('range'));
        head.append(label, meter, el('strong', '', count + ' (' + (change > 0 ? '+' : '') + change + ')'));
        item.append(head);
        item.ontoggle = () => {
          if (item.open && item.childElementCount === 1)
            item.append(
              rows(
                model.week.filter((p) => p.tags.includes(name)),
                (p) => cardButton(p, open),
              ),
            );
        };
        return item;
      }),
    );
    return root;
  }
  if (model.week.length) {
    const ask = el('details', 'daily-ask');
    const draft = el('textarea');
    draft.rows = 6;
    draft.setAttribute('aria-label', t('ask'));
    draft.value = [
      t('prompt'),
      shiftDay(day, -6) + ' – ' + day,
      t('range') + ' ' + model.week.length + ' · ' + t('prior') + ' ' + model.previousCount,
      ...model.tags
        .slice(0, 10)
        .map((tag) => '#' + tag.name + ' ' + tag.count + ' (' + t('prior') + ' ' + tag.previous + ')'),
    ].join('\n');
    const state = el('span', 'daily-help');
    state.setAttribute('role', 'status');
    const copy = button(t('copy'), 'daily-chip', async () => {
      try {
        await navigator.clipboard.writeText(draft.value);
        state.textContent = t('copied');
      } catch {
        draft.focus();
        draft.select();
      }
    });
    ask.append(el('summary', '', t('ask')), el('p', 'daily-help', t('manual')), draft, copy, state);
    root.append(ask);
  }
  root.append(
    el('h4', '', t('count')),
    rows(model.week, (p) => cardButton(p, open)),
  );
  return root;
}
