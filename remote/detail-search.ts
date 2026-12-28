import { parseSplitPart, splitDigest, type SplitDetail, type SplitIndex } from '../src/lib/mcp-split';
import { fold, type searchTerms } from '../src/lib/query';

export type DetailField = Exclude<keyof SplitDetail, 'id' | 'completeMemo'>;
type Card = SplitIndex['items'][number];
type Source = {
  verified?: true;
  readPart?(part: number, expected: string): Promise<string>;
};
type IndexPage = { index: SplitIndex; pageSlot?: number };

// 個別取得と詳細検索は同じ版・共有許可・ID・抜粋の照合を通す。
// ページ形式ではページ内の詳細番号は0で、クラウド上の番号だけがページごとに異なる。
export async function readDetails(store: Source, { index, pageSlot }: IndexPage, part: number) {
  const expected = index.parts[part];
  if (!store.readPart || !expected) throw new Error();
  const raw = await store.readPart(pageSlot ?? part, expected);
  if (!store.verified && (await splitDigest(raw)) !== expected) throw new Error();
  return parseSplitPart(raw, index, part);
}

// 一致した項目だけを短く返す。正規化で長さが変わった場合には、元の文字列を
// 誤った位置で切り出さず、一致した正規化後の文章から抜粋する。
function excerpt(value: string, normalized: string, word: string) {
  const position = normalized.indexOf(word);
  const source = fold(value.slice(position, position + word.length)) === word ? value : normalized;
  const start = Math.max(0, position - 50);
  return source.slice(start, start + 180).replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, '');
}

export async function scanDetails(
  pages: IndexPage[],
  store: Source,
  signal: AbortSignal,
  {
    detail,
    terms,
    offset = 0,
    limit = 5,
  }: {
    detail: DetailField;
    terms: ReturnType<typeof searchTerms>;
    offset?: number;
    limit?: number;
  },
  accepts: (card: Card) => boolean,
) {
  const first = terms.find((term) => !term.negative);
  if (!first) throw new Error();
  let total = 0;
  const items: { card: Card; excerpt: string }[] = [];
  for (const page of pages) {
    const { index } = page;
    if (detail === 'memo' && !index.scope.memos) throw new Error();
    if (detail === 'article' && !index.details.articles) throw new Error();

    // 詳細番号は索引の順にまとまっている。最大8ファイルを同時にメモリに載せず、
    // 対象カードがあり、かつ索引だけでは判定できないファイルを各1回だけ読む。
    let loaded: number | undefined;
    const rows = new Map<string, SplitDetail>();
    for (const card of index.items) {
      signal.throwIfAborted();
      if (!accepts(card)) continue;
      let value: string | undefined;
      if (detail === 'article' || card[`${detail}Truncated`]) {
        if (detail === 'article' && card.kind !== 'bookmark') continue;
        if (card.part === undefined) continue;
        if (loaded !== card.part) {
          rows.clear();
          const data = await readDetails(store, page, card.part);
          signal.throwIfAborted();
          for (const row of data) rows.set(row.id, row);
          loaded = card.part;
        }
        value = rows.get(card.id)?.[detail];
      } else value = card[detail];
      if (!value) continue;
      const normalized = fold(value);
      if (!terms.every(({ negative, term }) => negative !== normalized.includes(term))) continue;
      if (total >= offset && items.length < limit)
        items.push({ card, excerpt: excerpt(value, normalized, first.term) });
      total++;
    }
  }
  const end = offset + limit;
  return { detail, total, nextOffset: end < total ? end : null, items };
}
