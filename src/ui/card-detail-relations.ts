import { relatedItems } from '../lib/bookmark';
import { detailLabel } from '../lib/card-detail-labels';
import { cardHeading } from '../lib/card-heading';
import { nearbySaves, savedDay } from '../lib/daily';
import { dailyText } from '../lib/daily-text';
import { uiText } from '../lib/i18n';
import { noteBacklinks, noteOutgoing } from '../lib/note-backlinks';
import { isNoteUrl } from '../lib/note-url';
import type { Favorite, Query } from '../lib/types';
import { button, el } from './elements';
import { noteIndex } from './markdown-view';

type Cards = readonly Favorite[];
const incoming = new WeakMap<Cards, ReturnType<typeof noteBacklinks>>();
const related = new WeakMap<Cards, ReturnType<typeof relatedItems>>();

// 一覧を読み直すと、以前のカードと一緒に索引も解放される。
export function incomingCards(post: Favorite, cards: Cards) {
  let index = incoming.get(cards);
  if (!index) {
    index = noteBacklinks(cards, noteIndex(cards));
    incoming.set(cards, index);
  }
  return index.get(post.id) ?? [];
}

// 既に関連一覧を持っている画面では再計算しない。モバイルは必要になってから作る。
function relatedCards(post: Favorite, cards: Cards, existing?: ReturnType<typeof relatedItems>) {
  if (isNoteUrl(post.url)) return [];
  let index = existing ?? related.get(cards);
  if (!index) {
    index = relatedItems(cards);
    related.set(cards, index);
  }
  return index.get(post.id) ?? [];
}

const batchSize = 24;
const renderers = new WeakMap<HTMLDetailsElement, (count: number) => void>();

// 戻ったとき、以前の操作位置までボタンを復元してからフォーカスを合わせる。
export function restoreRelationPage(group: HTMLDetailsElement, count: number) {
  renderers.get(group)?.(count);
}

export function appendDetailRelations(
  root: HTMLElement,
  post: Favorite,
  cards: Cards,
  visit: (target: Favorite) => void,
  options: { expand?: boolean; related?: ReturnType<typeof relatedItems>; journal?: Query['journal'] } = {},
) {
  function add(key: string, label: string, items: Cards, expanded = false, range?: string) {
    if (!items.length) return;
    const section = el('details', 'detail-group ' + key);
    section.open = expanded;
    const summary = el('summary', '', label);
    summary.append(el('span', '', String(items.length)));
    section.append(summary);
    if (range) section.append(el('small', '', range));
    let index = 0;
    const more = button(uiText('もっと見る', 'Show more'), 'button secondary small detail-more', () => {
      const first = index;
      append(index + batchSize);
      section.querySelectorAll<HTMLButtonElement>('.detail-related')[first]?.focus({ preventScroll: true });
    });
    function append(count: number) {
      if (count <= index) return;
      more.remove();
      for (const next of items.slice(index, count)) {
        const name = next.notePath || cardHeading(next).title;
        const title = range ? savedDay(next) + ' · ' + name : name;
        const item = button(title, 'note-backlink detail-related', () => visit(next), 'chevron');
        item.dataset.target = next.id;
        section.append(item);
        index++;
      }
      section.dataset.rendered = String(index);
      if (index < items.length) section.append(more);
    }
    renderers.set(section, append);
    if (expanded) append(batchSize);
    section.addEventListener('toggle', () => {
      if (section.open && !index) append(batchSize);
    });
    root.append(section);
  }

  add(
    'detail-outgoing card-outgoing',
    detailLabel.outgoing(),
    noteOutgoing(post, noteIndex(cards)),
    options.expand,
  );
  add('note-backlinks', detailLabel.incoming(), incomingCards(post, cards));
  add(
    'detail-other related-cards',
    detailLabel.related(),
    relatedCards(post, cards, options.related),
    options.expand,
  );
  const nearby = nearbySaves(post, cards, options.journal);
  add('detail-nearby', dailyText('nearby'), nearby.cards, false, nearby.from + ' – ' + nearby.to);
}
