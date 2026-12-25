import type { FeedItem } from '../integrations/social-feed';

// 初回の選択と自動追加を分離。前回の先頭が消えた場合も、残っている次の境界までを新着とみなす。
// 過去に外した項目が自動で取り込まれないよう、境界不明なら手動での再確認に戻す。
export async function feedMarkers(items: readonly FeedItem[]) {
  const bytes = new TextEncoder();
  return Promise.all(
    items.map(async (item) => {
      const digest = await crypto.subtle.digest('SHA-256', bytes.encode(item.id));
      return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
    }),
  );
}
type Page = { items: FeedItem[]; cursor?: string };
export async function feedChanges(known: readonly string[], read: (cursor?: string) => Promise<Page>) {
  const previous = new Set(known),
    seen = new Set<string>(),
    pages = new Set<string>();
  const pending: FeedItem[] = [];
  let cursor: string | undefined;
  for (let n = 0; n < 5; n++) {
    const page = await read(cursor);
    const markers = await feedMarkers(page.items);
    for (const [i, key] of markers.entries()) {
      if (previous.has(key)) {
        const markers = [...seen, ...known].slice(0, 40);
        return { items: pending, markers };
      }
      if (seen.has(key)) continue;
      seen.add(key);
      pending.push(page.items[i]);
    }
    if (!page.cursor) {
      if (!pending.length) return { items: [], markers: known.slice() };
      if (!previous.size) return { items: pending, markers: [...seen].slice(0, 40) };
      return;
    }
    if (pages.has(page.cursor)) return;
    pages.add(page.cursor);
    cursor = page.cursor;
  }
}
