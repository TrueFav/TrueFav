import { manualOnlyDomains, siteName } from './domain-tags';
import { journalScope } from './journal-filter';
import { isNoteUrl } from './note-url';
import { isSocialBookmark } from './post-details';
import { filterPosts, fold, searchTerms, searchText, tagSuggestions } from './query';
import { quickMatcher } from './quick-match';
import { savedLinkKey } from './saved-link';
import { captureServiceForUrl } from './social';
import type { Favorite } from './types';
import { safeUrl } from './validation';

export type SidePanelMode = 'bookmarks' | 'social' | 'all';
export interface SidePanelSettings {
  mode: SidePanelMode;
  tag?: string;
  tags?: string[];
  network?: string;
}

// 1件のときは従来の形式を保ち、複数のときも旧版が先頭のタグを読めるようにする。
export const panelTagLimit = 32;
export function panelTags(settings: SidePanelSettings) {
  return settings.tags ?? (settings.tag ? [settings.tag] : []);
}

interface Options {
  query?: string;
  suggestSimilar?: boolean;
  pinned?: readonly string[];
  limit?: number;
  links?: readonly string[];
  // 端末内のサイドバーだけ。アドレスバーや外部拡張の候補に内部URLを含めない。
  pinnedNotes?: boolean;
  ranking?: readonly string[];
  excludeUrls?: Pick<ReadonlySet<string>, 'has'>;
}

export function normalizeSidePanelSettings(value?: unknown): SidePanelSettings {
  const settings: SidePanelSettings = { mode: 'bookmarks' };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return settings;
  const input = value as Record<string, unknown>;
  if (Object.hasOwn(input, 'mode') && (input.mode === 'social' || input.mode === 'all'))
    settings.mode = input.mode;
  const selected = new Set<string>();
  const raw =
    Object.hasOwn(input, 'tags') && Array.isArray(input.tags)
      ? input.tags.slice(0, panelTagLimit)
      : Object.hasOwn(input, 'tag')
        ? [input.tag]
        : [];
  for (const value of raw) {
    if (typeof value !== 'string') continue;
    const tag = value.trim().normalize('NFC');
    if (tag && tag.length <= 80) selected.add(tag);
  }
  const tags = [...selected];
  if (tags.length) settings.tag = tags[0];
  if (tags.length > 1) settings.tags = tags;
  // 旧版や追加サービスから保存したSNSも絞り込みの対象にできる。
  if (
    settings.mode !== 'bookmarks' &&
    Object.hasOwn(input, 'network') &&
    typeof input.network === 'string' &&
    /^[a-z][a-z0-9_-]{0,63}$/.test(input.network)
  )
    settings.network = input.network;
  return settings;
}

const textCache = new WeakMap<Favorite, string>();

// 本体と同じ条件で投稿と判定した後に、短縮URLやモバイル版を同じSNSにまとめる。
// Xのプロフィールのように、投稿ではない一般のページはブックマークのままにする。
function networkFor(item: Favorite, href: string): string | undefined {
  if (item.kind === 'post') return 'x';
  if (item.social?.network) return item.social.network;
  if (item.pixiv) return 'pixiv';
  if (!isSocialBookmark({ url: href })) return;
  const known = captureServiceForUrl(href);
  if (known) return known;
  const host = new URL(href).hostname.replace(/\.$/, '');
  const manual = manualOnlyDomains.find((name) => host === name || host.endsWith('.' + name));
  return manual ? siteName(manual).split('.')[0] : 'other';
}

function panelUrl(item: Favorite) {
  if (item.deletedAt || item.trashedAt || item.purged || (item.kind === 'bookmark' && item.file)) return;
  const href = safeUrl(item.url);
  if (!href) return;
  const host = new URL(href).hostname.replace(/\.$/, '');
  // メモや端末ファイルの内部キーを開かない。関連付けた共有URLにも置き換えない。
  if (host === 'deleted.invalid' || host === 'truefav.invalid' || host.endsWith('.truefav.invalid')) return;
  return href;
}

export function sidePanelNetwork(item: Favorite): string | undefined {
  const href = panelUrl(item);
  return href ? networkFor(item, href) : undefined;
}

// 入力前の候補では少数のカードだけを順に読む。一覧用の索引やタグ候補を組み立てない。
export function panelLinkFilter(settings: SidePanelSettings) {
  const { mode, network } = settings;
  const tags = panelTags(settings);
  return (item: Favorite) => {
    const href = panelUrl(item);
    if (!href || tags.some((tag) => !item.tags.includes(tag))) return false;
    const service = networkFor(item, href);
    if (network && service !== network) return false;
    return mode === 'all' || !!service === (mode === 'social');
  };
}

export const linkPinsKey = 'truefav:side-panel:links';
export const newTabKey = 'truefav:new-tab:pins';
export const newTabUnifiedKey = 'truefav:new-tab:unified-pins';
export const showSidebarPinsKey = 'truefav:side-panel:show-pins';

export function linkPins(value: unknown): string[] {
  return Array.isArray(value)
    ? [
        ...new Set(value.filter((id): id is string => typeof id === 'string' && !!id && id.length <= 8500)),
      ].slice(0, 50)
    : [];
}

// 保存・編集ごとに一覧の配列が入れ替わる。検索中は分類・並べ替え・タグ集計をやり直さない。
function indexLinks(posts: readonly Favorite[]) {
  const services = new Map<Favorite, string>();
  const rows: Favorite[] = [];
  const urls = new Map<string, Favorite>();
  const notes = new Map<string, Favorite>();
  let aliases: Map<string, Favorite> | undefined;
  for (const item of posts) {
    const href = panelUrl(item);
    if (!href) {
      if (
        item.kind === 'bookmark' &&
        !item.file &&
        !item.trashedAt &&
        !item.deletedAt &&
        !item.purged &&
        isNoteUrl(item.url)
      )
        notes.set(item.id, item);
      continue;
    }
    urls.set(href, item);
    const network = networkFor(item, href);
    if (network) services.set(item, network);
    rows.push(item);
  }
  let ordered: Favorite[] | undefined;
  let libraryRows: Favorite[] | undefined;
  const networks = [...new Set(services.values())].sort();
  const modes = new Map<SidePanelMode, { rows: Favorite[]; tags: string[]; available: Set<string> }>();
  const extra = new WeakMap<Favorite, string>();
  function find(url: string) {
    const href = safeUrl(url);
    if (!href) return;
    if (urls.has(href)) return urls.get(href);
    if (!aliases) {
      aliases = new Map();
      for (const item of rows) {
        const key = savedLinkKey(item.url);
        if (key && !aliases.has(key)) aliases.set(key, item);
      }
    }
    return aliases.get(savedLinkKey(href));
  }
  function candidates(settings: SidePanelSettings, options: Options) {
    const normalized = normalizeSidePanelSettings(settings);
    const { mode, network } = normalized;
    const selected = panelTags(normalized);
    if (!modes.has(mode)) {
      ordered ??= filterPosts(rows, { sort: 'saved-desc' });
      const filtered =
        mode === 'all' ? ordered : ordered.filter((item) => services.has(item) === (mode === 'social'));
      const tags = tagSuggestions(filtered);
      modes.set(mode, { rows: filtered, tags, available: new Set(tags) });
    }
    const indexed = modes.get(mode)!;
    const pinnedNotes =
      options.pinnedNotes && mode !== 'social' && !network && notes.size
        ? [...new Set(options.links)].flatMap((id) => notes.get(id) ?? [])
        : [];
    // 固定欄を開いたときは本人が選んだメモを残す。検索・絞り込みではタグ候補も一覧と同じ対象にする。
    const filtering = !!options.query?.trim() || selected.length > 0;
    const visibleNotes = filtering ? journalScope(pinnedNotes, 'exclude') : pinnedNotes;
    const visibleRows = visibleNotes.length ? [...visibleNotes, ...indexed.rows] : indexed.rows;
    const tags = visibleNotes.length
      ? [...new Set([...indexed.tags, ...tagSuggestions(visibleNotes)])]
      : indexed.tags;
    const available = visibleNotes.length ? new Set(tags) : indexed.available;
    const pinned = [...new Set(options.pinned)].filter((t) => available.has(t));
    return { ...match(visibleRows, options, selected, network), pinned, tags, networks };
  }

  // ショートカットの入力後は選択中の一覧から探す。固定していないメモも
  // リンクと同じ順で並べ、「今日のメモ」は通常の一覧と同様に除外する。
  function library(options: Options) {
    libraryRows ??= filterPosts([...rows, ...notes.values()], { sort: 'saved-desc' });
    return match(libraryRows, options, []);
  }

  function match(rows: Favorite[], options: Options, selected: string[], network?: string) {
    const words = searchTerms(options.query);
    const limit =
      options.limit !== undefined && Number.isFinite(options.limit)
        ? Math.max(0, Math.floor(options.limit))
        : 50;
    const pins = new Map(options.links?.map((id, index) => [id, index]));
    // 検索語のない「最近の保存」には開いた順を混ぜない。固定リンクの順序も維持する。
    if (words.length && options.ranking) {
      for (const id of options.ranking) {
        if (!pins.has(id)) pins.set(id, pins.size);
      }
    }
    const kept: Favorite[] = [],
      recent: Favorite[] = [];
    let total = 0;
    let first: Favorite | undefined;
    let firstRank = Infinity;
    const matchingTabs = new Set<string>();
    const similar = options.suggestSimilar && options.query ? quickMatcher(options.query) : undefined;
    const fallback: Favorite[] = [];
    for (const item of rows) {
      if ((network && services.get(item) !== network) || selected.some((tag) => !item.tags.includes(tag)))
        continue;
      if (words.length) {
        const text = searchText(item, textCache);
        let more = extra.get(item);
        if (more === undefined) {
          more = fold(
            [item.kind === 'post' ? safeUrl(item.url) : '', ...item.tags.map((t) => '#' + t)].join(' '),
          );
          extra.set(item, more);
        }
        if (words.some(({ negative, term }) => negative === (text.includes(term) || more.includes(term)))) {
          if (similar && total < limit && fallback.length < 10000 && !options.excludeUrls?.has(item.url))
            fallback.push(item);
          continue;
        }
      }
      // Enter で開く保存リンクは、タブとの重複を除く前の並びで決める。
      const rank = pins.get(item.id);
      if (!first || (rank !== undefined && rank < firstRank)) {
        first = item;
        firstRank = rank ?? Infinity;
      }
      if (options.excludeUrls?.has(item.url)) {
        matchingTabs.add(item.url);
        continue;
      }
      total++;
      const bucket = rank !== undefined ? kept : recent;
      if (bucket === kept || bucket.length < limit) bucket.push(item);
    }
    if (kept.length > 1) kept.sort((a, b) => pins.get(a.id)! - pins.get(b.id)!);
    const items = kept.concat(recent).slice(0, limit);
    if (similar && items.length < limit) {
      // 文字通りの一致で候補が埋まるときは、読み変換も誤入力の照合も行わない。
      const approximate = fallback.map((item) => ({ item, score: similar(item) })).filter((row) => row.score);
      approximate.sort(
        (a, b) => a.score - b.score || (pins.get(a.item.id) ?? Infinity) - (pins.get(b.item.id) ?? Infinity),
      );
      items.push(...approximate.slice(0, limit - items.length).map((row) => row.item));
      total += approximate.length;
      first ??= items[0];
    }
    return { items, first, total, matchingTabs };
  }
  return { find, candidates, library };
}
const indexes = new WeakMap<readonly Favorite[], ReturnType<typeof indexLinks>>();
function panelIndex(posts: readonly Favorite[]) {
  let index = indexes.get(posts);
  if (!index) {
    index = indexLinks(posts);
    indexes.set(posts, index);
  }
  return index;
}

export function savedPanelLink(posts: readonly Favorite[], url: string) {
  return panelIndex(posts).find(url);
}
export function sidePanelCandidates(
  posts: readonly Favorite[],
  settings: SidePanelSettings,
  options: Options = {},
) {
  return panelIndex(posts).candidates(settings, options);
}

export function quickCardCandidates(
  posts: readonly Favorite[],
  options: Pick<Options, 'query' | 'links' | 'ranking' | 'limit'>,
) {
  return panelIndex(posts).library({ ...options, suggestSimilar: true });
}
