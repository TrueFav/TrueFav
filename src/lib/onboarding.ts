import { localDay, savedDay, shiftDay } from './daily';
import { unorganized } from './domain-tags';
import type { Favorite } from './types';

export const goals = ['social', 'links', 'notes', 'ai', 'transfer'] as const;
export type Goal = (typeof goals)[number];
export const steps = ['search', 'tags', 'sync', 'board', 'rediscover', 'ai'] as const;
export type Step = (typeof steps)[number];
export type Surface = 'web' | 'extension' | 'mobile';

export interface Progress {
  goals: Goal[];
  started: boolean;
  skipped: boolean;
  found: boolean;
  done: Step[];
}

// 端末上の案内専用。検索語、件数、カード、日時、設定の許可状態は残さない。
export const progressKey = 'truefav:onboarding:1';
function valid<T extends string>(value: unknown, choices: readonly T[]): T[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is T => choices.includes(item)))];
}
export function decodeProgress(raw: string | null): Progress {
  let data;
  try {
    data = raw && JSON.parse(raw);
  } catch {
    /* 旧形式や不完全な記録を破棄する。 */
  }
  return {
    goals: valid(data?.goals, goals),
    started: data?.started === true,
    skipped: data?.skipped === true,
    found: data?.found === true,
    done: valid(data?.done, steps),
  };
}

let memory: Progress | undefined;
export function progress() {
  if (memory) return memory;
  try {
    return decodeProgress(localStorage.getItem(progressKey));
  } catch {
    return decodeProgress(null);
  }
}
export function saveProgress(patch: Partial<Progress>) {
  const next = { ...progress(), ...patch };
  try {
    localStorage.setItem(progressKey, JSON.stringify(next));
    memory = undefined;
  } catch {
    // 保存領域を使えない端末でも、今開いている間は閉じた案内を繰り返さない。
    memory = next;
  }
  return next;
}

export function recordPersonalSave() {
  if (!progress().started) saveProgress({ started: true });
}

export function finishStep(step: Step) {
  const { done } = progress();
  if (!done.includes(step)) saveProgress({ done: [...done, step] });
}

// 検索入力ごとに全件を調べ直さない。日付メモは通常の検索結果に出ないため除く。
export function libraryMilestones(cards: readonly Favorite[], day = localDay()) {
  const before = shiftDay(day, -6);
  let count = 0,
    tagged = false,
    older = false;
  for (const card of cards) {
    if (card.daily?.journal || card.trashedAt || card.deletedAt || card.purged) continue;
    count++;
    if (!tagged && !unorganized(card)) tagged = true;
    if (!older && savedDay(card) < before) older = true;
    if (tagged && older && count >= 10) break;
  }
  return { count, tagged, older };
}

export function nextStep(
  state: Progress,
  stats: ReturnType<typeof libraryMilestones>,
  returning: boolean,
  available: (step: Step) => boolean,
) {
  if (!state.started || state.skipped || !stats.count) return;
  const can = (step: Step) => !state.done.includes(step) && available(step);
  if (returning && can('sync')) return 'sync';
  if (stats.count < 3 && can('search')) return 'search';
  if (stats.count >= 3 && !stats.tagged && can('tags')) return 'tags';
  if (stats.count >= 3 && state.goals.includes('ai') && can('ai')) return 'ai';
  if (stats.count >= 5 && can('board')) return 'board';
  if (stats.older && can('rediscover')) return 'rediscover';
  if (stats.count >= 10 && can('ai')) return 'ai';
}
