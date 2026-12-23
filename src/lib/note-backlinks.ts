import { markdownReferences } from './markdown';
import { markdownLinks } from './markdown-links';
import type { Favorite } from './types';

// 開いている一覧にあるメモだけが対象。本文の解析はプレビューと同じ規則で行い、
// コード例、埋め込み画像、解決できない同名メモは参照元として数えない。
export function noteBacklinks(posts: readonly Favorite[], resolve = markdownLinks(posts)) {
  const incoming = new Map<string, Favorite[]>();
  for (const source of posts) {
    if (source.deletedAt || source.trashedAt || !source.memo?.includes('[')) continue;
    const seen = new Set<string>([source.id]);
    for (const ref of markdownReferences(source.memo)) {
      if (ref.image) continue;
      const target = resolve(source, ref.target, ref.kind);
      if (!target || seen.has(target.id)) continue;
      seen.add(target.id);
      const list = incoming.get(target.id) ?? [];
      list.push(source);
      incoming.set(target.id, list);
    }
  }
  return incoming;
}
