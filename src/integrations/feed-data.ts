export function entry(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function rows(data: unknown, limit: number) {
  if (!Array.isArray(data) || data.length > limit) throw new Error('Invalid feed page');
  return data.map(entry);
}

export function checkCursor(cursor: unknown): string | undefined {
  if (cursor === undefined) return;
  if (typeof cursor !== 'string' || !/^[!-~]{1,1024}$/.test(cursor)) throw new Error('Invalid feed cursor');
  return cursor;
}
