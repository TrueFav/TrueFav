import { domainTag, manualOnlyDomains, siteName } from './domain-tags';
import { isSocialBookmark } from './post-details';
import { filterPosts, fold, searchTerms, searchText, tagSuggestions } from './query';
import { savedLinkKey } from './saved-link';
import { captureOrigins } from './social';
import type { Favorite } from './types';
import { safeUrl } from './validation';

export type SidePanelMode = 'bookmarks' | 'social' | 'all';
export interface SidePanelSettings {
  mode: SidePanelMode;
  tag?: string;
  network?: string;
}

interface Options {
  query?: string;
  pinned?: readonly string[];
  limit?: number;
  links?: readonly string[];
  excludeUrls?: Pick<ReadonlySet<string>, 'has'>;
}

export function normalizeSidePanelSettings(value?: unknown): SidePanelSettings {
  const settings: SidePanelSettings = { mode: 'bookmarks' };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return settings;
  const input = value as Record<string, unknown>;
  if (Object.hasOwn(input, 'mode') && (input.mode === 'social' || input.mode === 'all'))
    settings.mode = input.mode;
  if (Object.hasOwn(input, 'tag') && typeof input.tag === 'string') {
    const tag = input.tag.trim().normalize('NFC');
    if (tag && tag.length <= 80) settings.tag = tag;
  }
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

const services = new Map(Object.entries(captureOrigins).map(([id, origin]) => [domainTag(origin), id]));
const textCache = new WeakMap<Favorite, string>();

// 本体と同じ条件で投稿と判定した後に、短縮URLやモバイル版を同じSNSにまとめる。
// Xのプロフィールのように、投稿ではない一般のページはブックマークのままにする。
function networkFor(item: Favorite, href: string): string | undefined {
  if (item.kind === 'post') return 'x';
  if (item.social?.network) return item.social.network;
  if (item.pixiv) return 'pixiv';
  if (!isSocialBookmark({ url: href })) return;
  const known = services.get(domainTag(href));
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

export const linkPinsKey = 'truefav:side-panel:links';
export const newTabKey = 'truefav:new-tab:pins';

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
  let aliases: Map<string, Favorite> | undefined;
  for (const item of posts) {
    const href = panelUrl(item);
    if (!href) continue;
    urls.set(href, item);
    const network = networkFor(item, href);
    if (network) services.set(item, network);
    rows.push(item);
  }
  const ordered = filterPosts(rows, { sort: 'saved-desc' });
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
    const { mode, tag, network } = normalizeSidePanelSettings(settings);
    const words = searchTerms(options.query);
    if (!modes.has(mode)) {
      const rows =
        mode === 'all' ? ordered : ordered.filter((item) => services.has(item) === (mode === 'social'));
      const tags = tagSuggestions(rows);
      modes.set(mode, { rows, tags, available: new Set(tags) });
    }
    const { rows, tags, available } = modes.get(mode)!;
    const pinned = [...new Set(options.pinned)].filter((t) => available.has(t));
    const limit =
      options.limit !== undefined && Number.isFinite(options.limit)
        ? Math.max(0, Math.floor(options.limit))
        : 50;
    const pins = new Map(options.links?.map((id, index) => [id, index]));
    const kept: Favorite[] = [],
      recent: Favorite[] = [];
    let total = 0;
    let first: Favorite | undefined;
    let firstRank = Infinity;
    for (const item of rows) {
      if ((network && services.get(item) !== network) || (tag && !item.tags.includes(tag))) continue;
      if (words.length) {
        const text = searchText(item, textCache);
        let more = extra.get(item);
        if (more === undefined) {
          more = fold(
            [item.kind === 'post' ? safeUrl(item.url) : '', ...item.tags.map((t) => '#' + t)].join(' '),
          );
          extra.set(item, more);
        }
        if (words.some(({ negative, term }) => negative === (text.includes(term) || more.includes(term))))
          continue;
      }
      // Enter で開く保存リンクは、タブとの重複を除く前の並びで決める。
      const rank = pins.get(item.id);
      if (!first || (rank !== undefined && rank < firstRank)) {
        first = item;
        firstRank = rank ?? Infinity;
      }
      if (options.excludeUrls?.has(item.url)) continue;
      total++;
      const bucket = rank !== undefined ? kept : recent;
      if (bucket === kept || bucket.length < limit) bucket.push(item);
    }
    if (kept.length > 1) kept.sort((a, b) => pins.get(a.id)! - pins.get(b.id)!);
    return { items: kept.concat(recent).slice(0, limit), first, total, pinned, tags, networks };
  }
  return { find, candidates };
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
