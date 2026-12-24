import type { AttachedImage } from '../../lib/attachments';
import type { NotionColumns } from '../../lib/migration-csv';

export interface ImportedLink {
  url: string;
  title: string;
  description?: string;
  savedAt?: string;
  folders: string[];
  folderId?: number;
  tags: string[];
}

export interface ImportedNote {
  title: string;
  body: string;
  tags: string[];
  created?: string;
  updated?: string;
  fileName?: string;
  notePath?: string;
  noteAliases?: string[];
  images?: AttachedImage[];
  skippedImages?: number;
  // 同一の書き出しを再度取り込んでも変わらない値。カードIDへの変換は本体で行う。
  identity: readonly unknown[];
}

export type ParsedMigration = {
  skipped: number;
  oversized?: number;
  resources?: number;
  encrypted?: number;
} & ({ notes: ImportedNote[] } | { bookmarks: ImportedLink[] });

export type ChooseColumns = (names: string[]) => Promise<NotionColumns | undefined>;

// ビルド時に登録する読取専用のアダプター。確認画面・重複排除・保存は本体が担当する。
export interface MigrationSource {
  accept: string;
  multiple?: boolean;
  // 復元と共用のファイル欄では明示した形式だけを自動判定する。
  detect?: { extensions: string[]; matches?(header: string): boolean };
  // 同じ形式で専用の読み方が必要な場合。未登録の移行元には戻さない。
  refine?(file: File): Promise<string | undefined>;
  groupBy: 'folders' | 'collections' | 'files' | 'notes' | 'links' | 'articles';
  // ファイルの相対パス・別名・選択した画像をメモに引き継ぐ場合だけ指定する。
  noteFiles?: { folderLabel(): string };
  // 本文から推定したタグは、共有条件に含めてよいか別途確認する。
  confirmTags?: boolean;
  displayName?(): string;
  previewTitle?(): string;
  notices?(): string[];
  label(): string;
  hint(supportsFolders?: boolean): string;
  read(files: readonly File[], choose?: ChooseColumns): Promise<ParsedMigration | undefined>;
}
