import { dailyText } from './daily-text';
import { translator } from './i18n';
import type { Favorite, Query } from './types';

const t = translator({
  'Exclude daily notes': ['오늘의 메모 제외', '排除每日笔记', '排除每日筆記'],
  'Include daily notes': ['오늘의 메모 포함', '包含每日笔记', '包含每日筆記'],
  'Daily notes only': ['오늘의 메모만', '仅每日笔记', '僅每日筆記'],
  'Daily notes from all dates': ['모든 날짜의 오늘의 메모', '所有日期的每日笔记', '所有日期的每日筆記'],
});

// 日付は保存時に記録済み。過去のメモにも同じ固定タグを表示し、利用者のマイタグや
// AIの共有対象を変更しない。同名のマイタグが付いた通常のメモとも区別できる。
export function journalTag() {
  return '#' + dailyText('journal');
}

export function journalMode({ journal }: Query) {
  return journal === 'include' || journal === 'only' ? journal : 'exclude';
}

export function matchesJournal(post: Favorite, mode: ReturnType<typeof journalMode>) {
  return mode === 'include' || !!post.daily?.journal === (mode === 'only');
}

export function journalScope(posts: Favorite[], value: Query['journal']) {
  const mode = journalMode({ journal: value });
  if (mode === 'include') return posts;
  return posts.filter((post) => matchesJournal(post, mode));
}

export function journalFilterLabel(value: Query['journal']) {
  if (value === 'only') return t('今日のメモだけ', 'Daily notes only');
  if (value === 'include') return t('今日のメモを含める', 'Include daily notes');
  return t('今日のメモを除く', 'Exclude daily notes');
}

export function journalFilterTitle() {
  return t('過去の日付を含む「今日のメモ」', 'Daily notes from all dates');
}
