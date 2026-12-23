import { pocket, raindrop } from './bookmark-csv';
import { bookmarks, hatena } from './bookmark-html';
import catalog from './catalog.json';
import { enex } from './enex';
import { keep } from './keep';
import { markdown } from './markdown';
import { notion } from './notion';
import type { MigrationSource } from './source';

// 読み取り処理はここに登録し、表示名・形式・表示順はガイドと共通の catalog.json で指定する。
const readers = {
  bookmarks,
  enex,
  markdown,
  keep,
  notion,
  raindrop,
  pocket,
  hatena,
} satisfies Record<string, MigrationSource>;

export type MigrationId = keyof typeof readers;

export function isMigrationId(value: string): value is MigrationId {
  return Object.hasOwn(readers, value);
}

export function migrationSource(id: MigrationId): MigrationSource {
  return readers[id];
}

export const migrationCatalog = catalog.map(({ id, name, format }) => {
  if (!/^[a-z][a-z0-9-]*$/.test(id) || !isMigrationId(id)) throw new Error('Unknown migration source');
  return { id, name, format };
});

const detectors = migrationCatalog.flatMap(({ id, format }) => {
  const rule = migrationSource(id).detect;
  return rule ? [{ id, format, ...rule }] : [];
});

// 専用の形式を先に、ほかのデータと拡張子を共有する形式を後に並べる。
// 表示名とファイル選択欄を同じ順序で作る。HTML等の重複は先頭の値だけを残す。
function fileTypes(sources: typeof detectors) {
  return {
    extensions: sources.flatMap(({ extensions }) => extensions),
    labels: sources.map(({ format }) => format),
  };
}

export const migrationFileTypes = {
  exclusive: fileTypes(detectors.filter((rule) => !rule.matches)),
  shared: fileTypes(detectors.filter((rule) => rule.matches)),
};

// 閲覧用HTMLやTrueFavのCSVは移行データと拡張子が同じ。先頭だけを一度読み、
// 複数の移行元に一致した場合は、登録順に依存せず取り込みを止める。
export async function detectMigrationFile(file: Blob, name: string): Promise<MigrationId | undefined> {
  const lower = name.toLowerCase();
  const candidates = detectors.filter(({ extensions }) => extensions.some((ext) => lower.endsWith(ext)));
  const header = candidates.some((rule) => rule.matches) ? await file.slice(0, 8192).text() : '';
  const found = candidates.filter((rule) => !rule.matches || rule.matches(header));
  if (found.length > 1) throw new SyntaxError();
  return found[0]?.id;
}

export async function resolveMigrationSource(id: MigrationId, files: readonly File[]): Promise<MigrationId> {
  const source = migrationSource(id);
  if (!files.length || (!source.multiple && files.length !== 1)) throw new SyntaxError();
  const refined = await source.refine?.(files[0]);
  if (refined === undefined) return id;
  if (!isMigrationId(refined) || files.length !== 1) throw new SyntaxError();
  return refined;
}
