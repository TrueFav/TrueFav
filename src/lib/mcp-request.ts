import { normalizeTags, safeUrl } from './validation';

export type McpRequest = { requestId: string; createdAt: string } & (
  | { op: 'bookmark'; url: string; title?: string; memo?: string; tags?: string[] }
  | { op: 'note'; title?: string; memo: string; tags?: string[] }
  | { op: 'tags'; id: string; base: string; tags: string[] }
  | { op: 'append' | 'replace'; id: string; base: string; memo: string }
  | { op: 'replace'; id: string; base: string; lines: number[]; checked: boolean; memo?: never }
);
export type WriteOp = McpRequest['op'];
export const MAX_INBOX_BYTES = 8 * 1024 * 1024;
export const MAX_REQUEST_BYTES = 128 * 1024;
export const MAX_CHECK_LINES = 100;
export const MAX_CHECK_LINE_NUMBER = 100_000;
export type InboxHeader = { format: 'truefav-inbox'; version: 1; key: string; tag: string };

function invalid(): never {
  throw new Error('Invalid TrueFav write request');
}
function strict(value: unknown, keys: string[]) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    invalid();
  return value as Record<string, unknown>;
}
function uuid(value: unknown) {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value)) invalid();
  return value;
}
function stamp(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value) ||
    !Number.isFinite(Date.parse(value))
  )
    invalid();
  return value;
}
function text(value: unknown, max: number, whitespace: 'trim' | 'preserve' = 'trim') {
  if (typeof value !== 'string' || value.length > max || value.includes('\0')) invalid();
  const trimmed = value.trim();
  if (!trimmed) invalid();
  return whitespace === 'preserve' ? value : trimmed;
}
function tags(value: unknown) {
  if (!Array.isArray(value) || value.length > 32) invalid();
  return normalizeTags(value.map((tag) => text(tag, 80)));
}

export function parseInboxHeader(value: unknown): InboxHeader {
  const row = strict(value, ['format', 'version', 'key', 'tag']);
  if (row.format !== 'truefav-inbox' || row.version !== 1) invalid();
  return { format: row.format, version: row.version, key: uuid(row.key), tag: text(row.tag, 80) };
}

// AIの提案には保存先や権限を持たせない。MCPサーバーでも受信側でも同じ形式を検査する。
export function parseMcpRequest(value: unknown): McpRequest {
  const fields = ['op', 'requestId', 'createdAt'];
  const row = strict(value, [...fields, 'url', 'title', 'memo', 'tags', 'id', 'base']);
  const head = { requestId: uuid(row.requestId), createdAt: stamp(row.createdAt) };
  const op = row.op;
  if (op === 'bookmark' || op === 'note') {
    strict(row, [...fields, 'title', 'memo', 'tags', ...(op === 'bookmark' ? ['url'] : [])]);
    const common = {
      ...head,
      ...(row.title !== undefined && { title: text(row.title, 2048) }),
      ...(row.tags !== undefined && { tags: tags(row.tags) }),
    };
    if (op === 'note') return { ...common, op, memo: text(row.memo, 20000) };
    const url = safeUrl(text(row.url, 8192));
    if (!url || url.length > 8192 || /(?:^|\.)truefav\.invalid\.?$/.test(new URL(url).hostname)) invalid();
    return { ...common, op, url, ...(row.memo !== undefined && { memo: text(row.memo, 20000) }) };
  }
  const target = { ...head, id: text(row.id, 68), base: stamp(row.base) };
  if (op === 'tags') {
    strict(row, [...fields, 'id', 'base', 'tags']);
    const add = tags(row.tags);
    if (!add.length) invalid();
    return { ...target, op, tags: add };
  }
  if (op === 'append' || op === 'replace') {
    strict(row, [...fields, 'id', 'base', 'memo']);
    // 置き換えはチェック欄以外が元の本文と一致するか照合する。字下げや末尾の改行も残す。
    const memo = text(row.memo, 20000, op === 'replace' ? 'preserve' : 'trim');
    return { ...target, op, memo };
  }
  return invalid();
}

// 分割保存の長いメモは、元の本文を複製せず、行番号とチェック状態だけを送る。
// PC用の受信ファイルは従来どおり parseMcpRequest で受け、差分形式は許可しない。
export function parseRemoteRequest(value: unknown): McpRequest {
  if (!value || typeof value !== 'object' || !('lines' in value)) return parseMcpRequest(value);
  const row = strict(value, ['op', 'requestId', 'createdAt', 'id', 'base', 'lines', 'checked']);
  const { lines, checked } = row;
  if (
    row.op !== 'replace' ||
    typeof checked !== 'boolean' ||
    !Array.isArray(lines) ||
    !lines.length ||
    lines.length > MAX_CHECK_LINES ||
    new Set(lines).size !== lines.length
  )
    invalid();
  for (const line of lines)
    if (!Number.isInteger(line) || line < 1 || line > MAX_CHECK_LINE_NUMBER) invalid();
  return {
    requestId: uuid(row.requestId),
    createdAt: stamp(row.createdAt),
    id: text(row.id, 68),
    base: stamp(row.base),
    op: 'replace',
    lines: [...lines],
    checked,
  };
}

// 追記前も受信時も、同じ上限・書式・重複検査を適用する。
// 行数が多い入力を一度に分割せず、改行がない末尾や空行はその場で拒否する。
export function parseInbox(bytes: Uint8Array<ArrayBuffer>, done?: ReadonlySet<string>) {
  if (!bytes.length || bytes.length > MAX_INBOX_BYTES) throw new Error('Invalid inbox size');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let offset = 0;
  function read(limit: number) {
    const end = bytes.indexOf(10, offset);
    if (end < 0) throw new Error('Incomplete inbox');
    if (end === offset || end - offset > limit) throw new Error('Invalid inbox line');
    const line = decoder.decode(bytes.subarray(offset, end));
    offset = end + 1;
    return JSON.parse(line);
  }

  const header = parseInboxHeader(read(4096));
  const seen = new Set<string>();
  const rows: McpRequest[] = [];
  while (offset < bytes.length) {
    const value = read(MAX_REQUEST_BYTES);
    const id = value?.requestId;
    if (seen.has(id)) throw new Error('Duplicate write request');
    seen.add(id);
    if (!done?.has(id)) rows.push(parseMcpRequest(value));
  }
  return { header, rows };
}
