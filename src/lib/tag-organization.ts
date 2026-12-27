import { planTagChanges, tagSelection } from './batch-tags';
import { domainTag, isSiteTag } from './domain-tags';
import { searchCriteria, searchKey, type SavedSearch } from './library-shortcuts';
import type { Favorite, Query } from './types';

export interface CountedTag {
  tag: string;
  count: number;
}

// 手動で並べた後に見つかったタグは従来の件数順で後ろに残す。ピンの順序は別途適用する。
export function orderTags(rows: CountedTag[], order: readonly string[]) {
  if (!order.length) return rows;
  const positions = new Map(order.map((tag, i) => [tag, i]));
  return rows
    .slice()
    .sort((a, b) => (positions.get(a.tag) ?? order.length) - (positions.get(b.tag) ?? order.length));
}

// 同一の条件を別名で保存した場合、明示的に開いたものを優先する。
export function layoutOwner(query: Query, searches: readonly SavedSearch[], selected?: string) {
  const criteria = searchCriteria(query);
  const key = searchKey(criteria);
  const matches = searches.filter((entry) => searchKey(entry.query) === key);
  const search = matches.find((entry) => entry.id === selected) ?? matches[0];
  if (search) return { search };
  if (criteria.tags?.length === 1) return { tag: criteria.tags[0] };
}

// 比較用の表記だけを丸める。C と C++、数字だけの差などを同一視しない。
function comparable(name: string) {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s_\-・]+/gu, '');
}

export function tagVariants(tags: readonly string[]) {
  const groups = new Map<string, string[]>();
  for (const tag of tags) {
    const key = comparable(tag);
    if (!key) continue;
    const group = groups.get(key) ?? [];
    group.push(tag);
    groups.set(key, group);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}

// 統合先が保存元と重なるカードでは、元のマイタグを消さない。
// 対象は確認時のスナップショット。実際の書き込みは通常の一括編集と同じ競合検査を通す。
export function planTagMerge(posts: Favorite[], source: string, target: string) {
  const ids = new Set<string>();
  let skipped = 0;
  if (source && target && source !== target) {
    for (const post of posts) {
      if (post.deletedAt || post.trashedAt || !post.tags.includes(source)) continue;
      const site = domainTag(post.url);
      if (isSiteTag(source, site)) continue;
      if (isSiteTag(target, site)) skipped++;
      else ids.add(post.id);
    }
  }
  const { targets } = tagSelection(posts, ids);
  return { ...planTagChanges(targets, [target].filter(Boolean), new Set(ids.size ? [source] : [])), skipped };
}
