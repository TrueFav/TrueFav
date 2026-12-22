// TrueFavから実際に選んだ保存リンクだけを端末内で集計する。
// キーがなければ無効。URL、検索語、個々のアクセス日時の一覧は持たない。
export const rankingKey = 'truefav:quick-search:ranking';
export type LinkUsage = { id: string; count: number; last: number };
const maxLinks = 200;

export function linkUsage(value: unknown): LinkUsage[] | undefined {
  if (!Array.isArray(value)) return;
  return value
    .slice(0, maxLinks)
    .filter(
      (r) =>
        typeof r?.id === 'string' &&
        /^(?:web-[a-f0-9]{64}|\d{1,30})$/.test(r.id) &&
        Number.isSafeInteger(r.count) &&
        r.count > 0 &&
        Number.isSafeInteger(r.last) &&
        r.last > 0,
    );
}

export function openedLink(rows: LinkUsage[], id: string, now: number) {
  const count = Math.min((rows.find((r) => r.id === id)?.count ?? 0) + 1, Number.MAX_SAFE_INTEGER);
  return [{ id, count, last: now }, ...rows.filter((r) => r.id !== id)].slice(0, maxLinks);
}

export function rankedLinks(rows: LinkUsage[], now: number) {
  // 1週間前の2回が今の1回に相当する。昔の常連が永久に上位を独占しないよう重みを制限する。
  const week = 7 * 24 * 60 * 60 * 1000;
  const score = (r: LinkUsage) => Math.min(r.count, 16) / (1 + Math.max(0, now - r.last) / week);
  return rows
    .slice()
    .sort((a, b) => score(b) - score(a) || b.last - a.last)
    .map((r) => r.id);
}

export function rankingUpdated() {
  // 他の画面には変更の有無だけを通知する。通信機能のない環境では次の表示時に読む。
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(rankingKey);
  channel.postMessage('changed');
  channel.close();
}
