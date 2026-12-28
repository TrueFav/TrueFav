import { describePage, parseCatalog, type Catalog } from './mcp-catalog';
import { maxBytes, type RemoteScope } from './mcp-remote-index';
import {
  collectSplitRows,
  encodeSplitIndex,
  encodeSplitRows,
  maxParts,
  parseSplitIndex,
  parseSplitPart,
  splitDigest,
  targetPartBytes,
  type Pending,
  type SplitOptions,
} from './mcp-split';

const pageCards = 120;
const pageBytes = 64 * 1024;
type Group = { rows: Pending[]; bytes: number; detail: number };

// 目次は古いページから並べる。索引と詳細を同じ区切りで作り、1件の取得に
// ほかのページの読み込みが必要にならないようにする。
function groupRows(rows: Pending[], scale: number, previous?: string[]) {
  const groups: Group[] = [];
  const capacity = Math.min(maxBytes, Math.floor(targetPartBytes * scale));
  let group: Group | undefined;
  for (const row of rows) {
    const size = row.indexSize + 1;
    const extra = row.detail ? row.detail.size + 1 : 0;
    const full =
      group &&
      (group.rows.length + 1 > pageCards * scale ||
        group.bytes + size > pageBytes * scale ||
        group.detail + extra > capacity);
    if (!group || (previous ? row.item.id === previous[groups.length - 1] : full)) {
      if (groups.length === maxParts) return;
      group = { rows: [], bytes: 0, detail: 1 };
      groups.push(group);
    } else if (full) return;
    group.rows.push(row);
    group.bytes += size;
    group.detail += extra;
    if (group.detail > maxBytes) return;
  }
  if (!previous || previous.length + 1 === groups.length) return groups;
}

function partition(rows: Pending[], previous?: string[]) {
  // 8ページに収まらない場合だけ、件数・索引・詳細の目安を同じ割合で緩める。
  // 1枚が大きい場合も、1ファイル4 MiBの上限は維持する。
  const oldest = rows.slice().reverse();
  let groups = groupRows(oldest, 1);
  let scale = 1;
  if (!groups) {
    let lo = 1024,
      hi = 1024 * 512;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (groupRows(oldest, mid / 1024)) hi = mid;
      else lo = mid + 1;
    }
    scale = lo / 1024;
    groups = groupRows(oldest, scale);
  }
  if (groups && previous?.length === groups.length - 1) {
    const slack = groups.length === maxParts ? 1.25 : 1;
    return groupRows(oldest, scale * slack, previous) ?? groups;
  }
  return groups;
}

export async function preparePagedIndex(
  scope: RemoteScope,
  details: SplitOptions,
  signal?: AbortSignal,
  previous?: string[],
  artworkGrants?: string[],
  longChecklist = false,
) {
  const input = await collectSplitRows(scope, details, signal, true, artworkGrants, longChecklist);
  // 小規模な共有では、目次を別途取りに行く費用を増やさない。
  const single = () => encodeSplitRows(input, true, signal, previous);
  if (input.rows.length <= pageCards && input.indexBytes + input.rows.length <= pageBytes) return single();
  const groups = partition(input.rows, previous);
  if (!groups || groups.length < 2) return single();

  const catalog: Catalog = { version: 3, scope: input.scope, details: input.details, pages: [] };
  const pages: string[] = [],
    parts: string[] = [];
  const files: { slot: number; text: string; hash: string }[] = [];
  const boundaries = groups.slice(1).map((group) => group.rows[0].item.id);
  let indexBytes = 0;
  for (const [page, group] of groups.entries()) {
    signal?.throwIfAborted();
    const rows = group.rows.reverse();
    const lines = rows.flatMap(({ detail }) => (detail ? [detail.text] : []));
    const part = lines.length ? '[' + lines.join(',') + ']' : '';
    const hash = part && (await splitDigest(part));
    const text = encodeSplitIndex(
      {
        version: 2,
        scope: input.scope,
        details: input.details,
        parts: hash ? [hash] : [],
        items: rows.map(({ item, detail }) => (detail ? { ...item, part: 0 } : item)),
      },
      true,
    );
    const index = parseSplitIndex(text);
    const info = await describePage(index, text);
    indexBytes += info.bytes;
    // ページごとのヘッダーが増えて従来の上限を超える場合も元の共有を送れるようにする。
    if (indexBytes > maxBytes) return single();
    catalog.pages.push(info);
    pages.push(text);
    files.push({ slot: maxParts + page, text, hash: info.hash });
    if (part) {
      parseSplitPart(part, index, 0);
      parts.push(part);
      files.push({ slot: page, text: part, hash });
    }
  }
  const text = JSON.stringify(catalog);
  // タグの種類が非常に多い場合や、短縮した振り分けIDが衝突した場合は全IDで検査する旧形式へ戻す。
  if (
    new TextEncoder().encode(text).length > maxBytes ||
    new Set(catalog.pages.flatMap((page) => page.ids)).size !== input.rows.length
  )
    return single();
  parseCatalog(text);
  return { text, parts, pages, files, boundaries, count: input.rows.length, total: input.total, indexBytes };
}
