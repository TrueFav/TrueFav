import type { Language } from './i18n';
import type { Goal } from './onboarding';

// URL・初回案内・デモで使う識別子。順番と名前はここだけで管理する。
export const styleIds = [
  'journal',
  'collection',
  'bookmarks',
  'knowledge',
  'reading',
  'travel',
  'ai',
] as const;
export type StyleId = (typeof styleIds)[number];

const titles: Record<Language, Record<StyleId, string>> = {
  ja: {
    journal: '手帳',
    collection: 'コレクション',
    bookmarks: 'ブックマーク',
    knowledge: '知識ベース',
    reading: 'あとで読む',
    travel: '旅行と買い物',
    ai: 'AIの外部記憶',
  },
  en: {
    journal: 'Daily planner',
    collection: 'Collections',
    bookmarks: 'Bookmarks',
    knowledge: 'Knowledge base',
    reading: 'Read later',
    travel: 'Travel and shopping',
    ai: 'Memory for AI',
  },
  ko: {
    journal: '다이어리',
    collection: '컬렉션',
    bookmarks: '북마크',
    knowledge: '지식 노트',
    reading: '나중에 읽기',
    travel: '여행과 쇼핑',
    ai: 'AI의 외부 기억',
  },
  'zh-CN': {
    journal: '日程手账',
    collection: '个人收藏',
    bookmarks: '书签',
    knowledge: '知识库',
    reading: '稍后阅读',
    travel: '旅行和购物',
    ai: 'AI 的外部记忆',
  },
  'zh-TW': {
    journal: '日常手帳',
    collection: '個人收藏',
    bookmarks: '書籤',
    knowledge: '知識庫',
    reading: '稍後閱讀',
    travel: '旅行與購物',
    ai: 'AI 的外部記憶',
  },
};

export function styleTitle(id: StyleId, lang: Language) {
  return titles[lang][id];
}

export function isStyleId(value: unknown): value is StyleId {
  return styleIds.some((id) => value === id);
}

export function stylesPath(lang: Language, id?: StyleId) {
  const guide = '/guide/' + (lang === 'ja' ? '' : lang + '/');
  return guide + '#use-cases' + (id ? '-' + id : '');
}

const examples: Record<Goal, StyleId[]> = {
  notes: ['journal', 'knowledge'],
  social: ['collection', 'travel'],
  links: ['bookmarks', 'reading', 'travel'],
  transfer: ['bookmarks', 'knowledge'],
  ai: ['ai', 'knowledge'],
};

// 最後に選んだ目的が先頭に入る。複数選んだ場合はそれぞれの代表例を先に紹介する。
export function recommendedStyles(goals: readonly Goal[]): StyleId[] {
  const sets = goals.map((goal) => examples[goal]);
  return [...new Set([...sets.map(([first]) => first), ...sets.flat()])];
}
