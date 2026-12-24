import type { CardReference } from '../lib/card-detail-target';
import { restoreRelationPage } from './card-detail-relations';

// 同じカードを何度訪れても、読む位置は訪問ごとに別に持つ。
export type Page = CardReference & {
  scroll: number;
  expanded?: string[];
  rendered?: Record<string, number>;
  focus?: number;
};

export function pageFor({ id, savedAt }: CardReference): Page {
  return { id, savedAt, scroll: 0 };
}

export function rememberSelection(input?: HTMLTextAreaElement) {
  if (!input) return;
  const { selectionStart, selectionEnd, selectionDirection, scrollTop } = input;
  return () => {
    if (!input.isConnected) return;
    input.focus({ preventScroll: true });
    input.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
    input.scrollTop = scrollTop;
  };
}

const controls = (body: HTMLElement) =>
  Array.from(body.querySelectorAll<HTMLElement>('a,button,summary,input,textarea'));

// モバイルでは見出しを含むシート全体、PCでは本文だけがスクロールする。
export function rememberPosition(page: Page, body: HTMLElement, scroll = body) {
  page.scroll = scroll.scrollTop;
  const groups = Array.from(body.querySelectorAll('details'));
  page.expanded = groups.filter((group) => group.open).map((group) => group.className);
  page.rendered = Object.fromEntries(
    groups
      .filter((group) => group.dataset.rendered)
      .map((group) => [group.className, Number(group.dataset.rendered)]),
  );
  const index = controls(body).indexOf(document.activeElement as HTMLElement);
  if (index >= 0) page.focus = index;
}

export function restorePosition(page: Page, body: HTMLElement, scroll = body) {
  if (page.expanded) {
    for (const group of body.querySelectorAll('details')) {
      restoreRelationPage(group, page.rendered?.[group.className] ?? 0);
      group.open = page.expanded.includes(group.className);
    }
  }
  scroll.scrollTop = page.scroll;
  return page.focus === undefined ? undefined : controls(body)[page.focus];
}
