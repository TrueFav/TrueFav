import type { DailySection } from './daily';

// ホームで選べる項目と順序だけを共有する。端末や表示先ごとの許可は呼び出し側で管理する。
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
