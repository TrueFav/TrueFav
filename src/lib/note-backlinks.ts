import { markdownReferences } from './markdown';
import { markdownLinks } from './markdown-links';
import type { Favorite } from './types';

// 開いている一覧の同じ索引を使い、本文の出現順で参照先を一度ずつ返す。
// プレビューと同じ規則でコード、画像や曖昧な名前を除く。
export function noteOutgoing(source: Favorite, resolve: ReturnType<typeof markdownLinks<Favorite>>) {
  const targets: Favorite[] = [];
  if (source.deletedAt || source.trashedAt || !source.memo?.includes('[')) return targets;
  const seen = new Set<string>([source.id]);
  for (const ref of markdownReferences(source.memo)) {
    if (ref.image) continue;
    const target = resolve(source, ref.target, ref.kind);
    if (!target || seen.has(target.id)) continue;
    seen.add(target.id);
    targets.push(target);
  }
  return targets;
}

export function noteBacklinks(posts: readonly Favorite[], resolve = markdownLinks(posts)) {
  const incoming = new Map<string, Favorite[]>();
  for (const source of posts) {
    for (const target of noteOutgoing(source, resolve)) {
      const list = incoming.get(target.id) ?? [];
      list.push(source);
      incoming.set(target.id, list);
    }
  }
  return incoming;
}
