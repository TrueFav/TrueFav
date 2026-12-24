import { uiText } from '../lib/i18n';
import { searchReasons, type MatchSource } from '../lib/search-reasons';
import type { Favorite } from '../lib/types';
import './styles/search-reasons.css';
import { highlightRanges } from '../lib/search-context';

// 保存した文字列は HTML として解釈しない。リンクやボタン自体の属性はそのまま使う。
export function highlightText<T extends HTMLElement>(node: T, query: string) {
  if (!query.trim()) return node;
  const text = node.textContent ?? '';
  const ranges = highlightRanges(text, query);
  if (!ranges.length) return node;
  let offset = 0;
  node.replaceChildren();
  for (const { start, end } of ranges) {
    const mark = document.createElement('mark');
    mark.textContent = text.slice(start, end);
    node.append(text.slice(offset, start), mark);
    offset = end;
  }
  node.append(text.slice(offset));
  return node;
}

const reasonText: Record<MatchSource, () => string> = {
  title: () => uiText('タイトルに一致', 'Title match'),
  text: () => uiText('本文に一致', 'Text match'),
  memo: () => uiText('メモに一致', 'Note match'),
  tags: () => uiText('タグに一致', 'Tag match'),
  author: () => uiText('投稿者に一致', 'Author match'),
  address: () => uiText('URLに一致', 'URL match'),
  article: () => uiText('記事本文に一致', 'Article match'),
};

export function appendSearchReasons(
  parent: HTMLElement,
  card: Favorite,
  query: string,
  options: Parameters<typeof searchReasons>[2],
) {
  if (!query.trim()) return;
  const sources = searchReasons(card, query, options);
  if (!sources.length) return;
  const hint = document.createElement('span');
  hint.className = 'search-reasons';
  hint.textContent = sources.map((source) => reasonText[source]()).join(' · ');
  parent.append(hint);
}
