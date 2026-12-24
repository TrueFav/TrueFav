import { uiText } from '../lib/i18n';
import { fold, searchTerms } from '../lib/query';
import { socialInfo } from '../lib/social';
import type { Favorite, Query, WorkTagSite } from '../lib/types';
import { button, el } from './elements';

export function relatedLabel(item: Favorite, count: number) {
  return item.kind === 'bookmark'
    ? uiText(
        'このページを紹介した投稿 {0}件',
        count === 1 ? '{0} post links to this page' : '{0} posts link to this page',
        count,
      )
    : uiText(
        '関連するブックマーク {0}件',
        count === 1 ? '{0} related bookmark' : '{0} related bookmarks',
        count,
      );
}

export function workTagButtons(
  { site, tags }: { site: WorkTagSite; tags: string[] },
  filterByWorkTag: (tag: NonNullable<Query['workTag']>) => void,
  expanded = false,
  search?: string,
) {
  const label =
    socialInfo[site].name +
    (site === 'pixiv' ? uiText('の作品タグ', ' work tags') : uiText('のタグ', ' tags'));
  const list = el('div', 'work-tags');
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', label);

  const terms = searchTerms(search).filter((word) => !word.negative);
  const items = tags.map((tag, index) => {
    const text = '#' + tag;
    const item = button(text, 'work-tag', () => {
      filterByWorkTag({ site, name: tag });
    });

    // 4件目以降のタグが検索に一致したら、最初から一覧を開いて見えるようにする。
    if (terms.some(({ term }) => fold(text).includes(term))) {
      item.replaceChildren(el('mark', '', text));
      if (index >= 3) expanded = true;
    }
    item.title = label + uiText('「', '“') + tag + uiText('」で絞り込む', '” · Filter');
    return item;
  });
  list.append(...items);

  if (tags.length > 3) {
    const toggle = el('button', 'work-tags-more');
    toggle.type = 'button';
    const update = () => {
      for (const item of items.slice(3)) item.hidden = !expanded;
      toggle.textContent = expanded
        ? uiText('折りたたむ', 'Show less')
        : uiText('ほか', 'Show ') + (tags.length - 3) + uiText('件', ' items');
      toggle.setAttribute('aria-expanded', String(expanded));
    };

    toggle.addEventListener('click', () => {
      expanded = !expanded;
      update();
    });
    update();
    list.append(toggle);
  }

  return list;
}
