import { domainTag, manualOnlyDomains, siteName } from './domain-tags';
import { isSocialBookmark } from './post-details';
import { filterPosts, fold, searchTerms, searchText, tagSuggestions } from './query';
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

export function sidePanelCandidates(
  posts: readonly Favorite[],
  settings: SidePanelSettings,
  options: Options = {},
) {
  const { mode, tag, network } = normalizeSidePanelSettings(settings);
  const words = searchTerms(options.query);
  const networks = new Set<string>();
  const visible: Favorite[] = [];
  const matches: Favorite[] = [];
  for (const item of posts) {
    const href = panelUrl(item);
    if (!href) continue;
    const service = networkFor(item, href);
    if (service) networks.add(service);
    if ((service && mode === 'bookmarks') || (!service && mode === 'social')) continue;
    // 0件になってもタグやSNSの選択肢を残し、同じ画面で条件を変えられるようにする。
    visible.push(item);
    if ((network && service !== network) || (tag && !item.tags.includes(tag))) continue;
    if (words.length) {
      const text = searchText(item, textCache);
      const extra = fold([item.kind === 'post' ? href : '', ...item.tags.map((t) => '#' + t)].join(' '));
      if (words.some(({ negative, term }) => negative === (text.includes(term) || extra.includes(term))))
        continue;
    }
    matches.push(item);
  }

  const tags = tagSuggestions(visible);
  const available = new Set(tags);
  const pinned = [...new Set(options.pinned)].filter((tag) => available.has(tag));
  const limit =
    options.limit !== undefined && Number.isFinite(options.limit) ? Math.max(0, options.limit) : 50;
  // 先に件数を切ると古いカードが検索から漏れる。本体の保存日時順で表示分だけを返す。
  const items = filterPosts(matches, { sort: 'saved-desc' }).slice(0, limit);
  return { items, total: matches.length, pinned, tags, networks: [...networks].sort() };
}
