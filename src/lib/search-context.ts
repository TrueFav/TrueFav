import { fold, searchTerms } from './query';

// 検索には表記をそろえた文字列を使い、画面では元の表記のまま強調する。
export function highlightRanges(value: string, query: string) {
  const terms = searchTerms(query).filter((word) => !word.negative);
  if (!terms.length) return [];

  const normalized = fold(value);
  const hits = terms
    .map(({ term }) => ({ start: normalized.indexOf(term), length: term.length }))
    .filter((hit) => hit.start >= 0)
    .sort((a, b) => a.start - b.start || b.length - a.length);
  if (!hits.length) return [];

  // 「㌔」を「キロ」に変換すると文字数が変わる。検索結果の位置を元の文字に戻すための対応表を作る。
  const offsets: number[] = [];
  if (normalized.length !== value.length) {
    for (const { segment, index } of segments(value)) {
      const length = fold(segment).length;
      for (let i = 0; i < length; i++) offsets.push(index);
    }
    offsets.push(value.length);
  }

  let cursor = 0;
  const ranges = [];
  for (const { start, length } of hits) {
    const from = offsets[start] ?? start;
    let to = start + length;
    while (to < offsets.length && offsets[to] === offsets[to - 1]) to++;
    const end = offsets[to] ?? to;
    if (from < cursor) continue;
    ranges.push({ start: from, end });
    cursor = end;
  }
  return ranges;
}

function* segments(value: string) {
  if (typeof Intl.Segmenter === 'function') {
    yield* new Intl.Segmenter('ja').segment(value);
    return;
  }
  let index = 0;
  for (const segment of value) {
    yield { segment, index };
    index += segment.length;
  }
}

// 表示上限は文字単位。切り口がサロゲートペアの途中にならないようにする。
export function matchContext(value: string, start: number, end: number, left = 8, right = 12) {
  const before = Array.from(value.slice(Math.max(0, start - left * 2), start))
    .slice(-left)
    .join('');
  const after = Array.from(value.slice(end, end + right * 2))
    .slice(0, right)
    .join('');
  return {
    before: (start > before.length ? '…' : '') + before,
    after: after + (end + after.length < value.length ? '…' : ''),
  };
}
export function matchedExcerpt(value: string, query: string) {
  if (!query.trim() || !value) return;
  const hits = highlightRanges(value, query);
  const hit = hits[0];
  if (!hit) return;
  // 離れた場所にある複数の検索語は、間の長い本文で2番目の語を押し出さない。
  const distant = hits.find((next) => next.start > hit.end + 112);
  if (distant) {
    const first = matchContext(value, hit.start, hit.end, 18, 38);
    const second = matchContext(value, distant.start, distant.end, 18, 38);
    return (
      first.before +
      value.slice(hit.start, hit.end) +
      first.after +
      ' ' +
      second.before +
      value.slice(distant.start, distant.end) +
      second.after
    );
  }
  const { before, after } = matchContext(value, hit.start, hit.end, 18, 112);
  return before + value.slice(hit.start, hit.end) + after;
}
