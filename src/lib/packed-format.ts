import { uiText } from './i18n';
import { validatedRecord } from './library-record';
import { invalidSyncFile } from './sync-recovery';
import type { Favorite } from './types';
import { UserError } from './user-error';
import { normalizePost } from './validation';

// 挿入や削除で別のファイルの境界がずれないよう、保存日時や一覧の順番は使わない。
export const packName = /^pack-v1-[0-3][0-9a-f]\.json$/;
export const singleName = /^(\d{1,30}|web-[a-f0-9]{64})\.json$/;
export const maxPackBytes = 64 * 1024 * 1024;
export function groupOf(id: string) {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return 'pack-v1-' + (hash & 63).toString(16).padStart(2, '0') + '.json';
}

export function checkPack(valid: unknown): asserts valid {
  if (!valid)
    throw new UserError(
      uiText(
        '同期データを確認できませんでした。同期をやり直してください。',
        'Couldn’t verify synced data. Try syncing again.',
      ),
    );
}

// 個別ファイルのあるカードは、その版と一致する間だけまとめたコピーを使う。
// Drive の場合は同じファイル名が再利用されても区別するためIDも含める。
export interface FileStamp {
  revision: string;
  file?: string;
}
export function matches(a?: FileStamp, b?: FileStamp) {
  return !!a && !!b && a.revision === b.revision && a.file === b.file;
}

export async function fingerprint(value: string) {
  const bytes = new TextEncoder().encode(value);
  checkPack(bytes.length <= maxPackBytes);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
}

type Source = [string, string, string | null];
interface Pack {
  // 2 は旧ファイルの整理中だけ使う。すべて片付いたら通常の 1 に戻す。
  // 0.21.1 が途中の状態を通常の控えとして上書きすることも防ぐ。
  format: 1 | 2;
  name: string;
  cards: Favorite[];
  sources: Source[];
}

export async function encodePack(
  name: string,
  posts: readonly Favorite[],
  singles: ReadonlyMap<string, FileStamp> = new Map(),
  format: Pack['format'] = 1,
) {
  const cards = posts.map(normalizePost).sort((a, b) => (a.id < b.id ? -1 : a.id === b.id ? 0 : 1));
  const sources: Source[] = [];
  for (const { id } of cards) {
    checkPack(groupOf(id) === name);
    const source = singles.get(id);
    if (source) sources.push([id, source.revision, source.file ?? null]);
  }
  checkPack(format === 1 || sources.length > 0);
  const data: Pack = { format, name, cards, sources };
  const digest = await fingerprint(JSON.stringify(data));
  const text = JSON.stringify({ ...data, digest });
  checkPack(new TextEncoder().encode(text).length <= maxPackBytes);
  return { text, digest, cards };
}

export async function decodePack(name: string, raw: unknown) {
  const data = parseSyncFile(raw) as Pack & { digest: string };
  checkPack(data && data.name === name && (data.format === 1 || data.format === 2) && packName.test(name));
  const { format, cards, sources, digest } = data;
  checkPack(Array.isArray(cards) && Array.isArray(sources) && sources.length <= cards.length);
  checkPack(format === 1 || sources.length > 0);
  if ((await fingerprint(JSON.stringify({ format, name, cards, sources }))) !== digest)
    throw invalidSyncFile();
  const originals = new Map<string, FileStamp>();
  for (const source of sources) {
    checkPack(Array.isArray(source) && source.length === 3);
    const [id, revision, file] = source;
    checkPack(!originals.has(id) && typeof revision === 'string' && revision);
    checkPack(file === null || (typeof file === 'string' && file));
    originals.set(id, { revision, file: file ?? undefined });
  }
  // 一部でも検証できないグループを上書きしない。検査前の値は保存しない。
  const records = new Map<string, Favorite>();
  for (let i = 0; i < cards.length; i += 64) {
    const batch = await Promise.all(cards.slice(i, i + 64).map(validatedRecord));
    for (const post of batch) {
      checkPack(groupOf(post.id) === name && !records.has(post.id));
      records.set(post.id, post);
    }
  }
  for (const id of originals.keys()) checkPack(records.has(id));
  return { records, originals, digest, retiring: format === 2 };
}

export function parseSyncFile(raw: unknown) {
  if (typeof raw !== 'string') return raw;
  checkPack(raw.length <= maxPackBytes);
  try {
    return JSON.parse(raw);
  } catch {
    throw invalidSyncFile();
  }
}
