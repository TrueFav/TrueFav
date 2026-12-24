import type { DailySection } from './daily';
import { newTabKey } from './side-panel';

export const homeSections = [
  'journal',
  'tasks',
  'later',
  'resume',
  'reminders',
  'discover',
  'week',
] as const satisfies readonly DailySection[];
export type HomeSection = (typeof homeSections)[number];
export type HomeBlock = 'pins' | HomeSection;
export type HomeTile = { section: HomeSection; count: number; labels: string[] };
export type NewTabHome = { searchOnly: boolean; blocks: (HomeTile | { section: 'pins' })[] };

export const homeOrderKey = 'truefav:new-tab:home:order';
export const searchOnlyKey = 'truefav:new-tab:home:search-only';
export const homeKey = (section: HomeBlock) =>
  section === 'pins' ? newTabKey : 'truefav:new-tab:home:' + section;
export const homeKeys = [homeOrderKey, searchOnlyKey, ...homeSections.map(homeKey)];

export function isHomeSection(value: unknown): value is HomeSection {
  return homeSections.some((section) => section === value);
}

// 並べ替えは同意とは別に保存する。他タブで表示を解除した項目を、順序の保存で復活させない。
export function homeOrder(value: unknown): HomeBlock[] {
  const order = new Set<HomeBlock>();
  if (Array.isArray(value)) {
    for (const key of value) if (key === 'pins' || isHomeSection(key)) order.add(key);
  }
  order.add('pins');
  for (const key of homeSections) order.add(key);
  return [...order];
}

export function selectedHomeSections(saved: Record<string, unknown>) {
  return saved[searchOnlyKey] === true ? [] : homeSections.filter((key) => saved[homeKey(key)] === true);
}
