import { bookmarkId, createBookmark } from './bookmark';
import { migrationSource, type MigrationId } from '../integrations/migrations';
import type {
  ImportedLink,
  ImportedNote,
  ParsedMigration,
  ChooseColumns,
} from '../integrations/migrations/source';
import { detectMigrationCsv } from './migration-csv';
import type { ImportedBookmarks } from './bookmarks-direct';
import { noteUrl } from './note-url';
import { addMigrationCards, existingMigrationKeys, notifyArticleChanges } from './repository';
import { savedLinkKey } from './saved-link';
import { normalizePost } from './validation';
import { UserError } from './user-error';
import type { Bookmark } from './types';

type Entry = ImportedLink | ImportedNote;

interface Preview {
  added: number;
  repeated: number;
  omittedTags: number;
  images: number;
  skippedImages: number;
  samples: Pick<Bookmark, 'title' | 'tags'>[];
}
export interface MigrationGroup {
  id: number;
  names: string[];
  count: number;
}
export interface MigrationSummary extends Preview {
  kind: MigrationId;
  groups: MigrationGroup[];
  preview(selected: ReadonlySet<number>, markdownTags?: boolean): Preview;
  hasMarkdownTags: boolean;
  total: number;
  existing: number;
  skipped: number;
  resources: number;
  encrypted: number;
  oversized: number;
}
export interface MigrationChoice {
  tags: boolean;
  // 従来の一律 tags: true では本文由来のタグを AI の共有条件に加えない。
  markdownTags?: boolean;
  groups?: ReadonlySet<number>;
}
type Approve = (summary: MigrationSummary) => Promise<MigrationChoice | undefined>;
type Progress = (phase: 'check' | 'restore', count: number, total: number) => void;
type Imported = (cards: Bookmark[]) => void;

async function noteCard(entry: ImportedNote, kind: MigrationId): Promise<Bookmark> {
  // ENEX / Markdown の旧版と同じキーを維持し、移行元ごとに名前空間を分ける。
  const hex = (await bookmarkId('truefav:' + kind + ':1:' + JSON.stringify(entry.identity))).slice(4);
  const url = noteUrl(
    [
      hex.slice(0, 8),
      hex.slice(8, 12),
      '4' + hex.slice(13, 16),
      '8' + hex.slice(17, 20),
      hex.slice(20, 32),
    ].join('-'),
  );
  const savedAt = ('created' in entry && entry.created) || entry.updated || new Date().toISOString();
  const card = normalizePost({
    kind: 'bookmark',
    id: await bookmarkId(url),
    url,
    title: entry.title,
    memo: entry.body,
    ...(kind === 'markdown' && {
      notePath: entry.notePath,
      noteAliases: entry.noteAliases,
      attachments: entry.images?.length ? { images: entry.images } : undefined,
    }),
    savedAt,
    updatedAt: entry.updated || savedAt,
  });
  if (card.kind !== 'bookmark') throw new SyntaxError();
  return card;
}

async function linkCard(entry: ImportedLink) {
  if (new URL(entry.url).hostname.replace(/\.$/, '') === 'files.truefav.invalid') throw new SyntaxError();
  const card = await createBookmark(
    { url: entry.url, title: entry.title, text: '', memo: entry.description },
    true,
  );
  if (entry.savedAt) card.updatedAt = card.savedAt = entry.savedAt;
  return card;
}

// マイタグに変換できない値を切り詰めて別のタグにしてしまわない。
function addTags(card: Bookmark, tags: string[]) {
  let omitted = 0;
  for (const value of tags) {
    const tag = value.trim().normalize('NFC');
    if (!tag || card.tags.includes(tag)) continue;
    if (tag.length > 80 || card.tags.length >= 32) omitted++;
    else card.tags.push(tag);
  }
  return omitted;
}

export async function migrateSource(
  id: MigrationId,
  files: readonly File[],
  approve: Approve,
  progress?: Progress,
  imported?: Imported,
  choose?: ChooseColumns,
) {
  if (!files.length || (!migrationSource(id).multiple && files.length !== 1)) throw new SyntaxError();
  // 一般のHTML選択欄でも、はてなの非公開ブックマークを通常のリンクとして取り込まない。
  if (
    id === 'bookmarks' &&
    /<title>\s*(?:はてなブックマーク|hatena(?:::|\s+)bookmark)/i.test(await files[0].slice(0, 16384).text())
  )
    id = 'hatena';
  const parsed = await migrationSource(id).read(files, choose);
  if (parsed) return prepareMigration(parsed, id, approve, progress, imported);
}

// 直接読み込んだ候補も、HTMLと同じ順序で選択・重複判定・取り消し用の記録を行う。
export function migrateBookmarks(
  parsed: ImportedBookmarks,
  approve: Approve,
  progress?: Progress,
  imported?: Imported,
) {
  return prepareMigration(parsed, 'bookmarks', approve, progress, imported);
}

// 既存の一括取り込み入口も、明示的な移行元選択と同じ読取処理を使う。
export async function migrateLibrary(
  file: Blob,
  kind: 'enex' | 'bookmarks' | 'csv' | 'hatena',
  approve: Approve,
  progress?: Progress,
  imported?: Imported,
) {
  const id = kind === 'csv' ? detectMigrationCsv(await file.slice(0, 8192).text()) : kind;
  if (!id) throw new SyntaxError();
  return migrateSource(
    id,
    [file instanceof File ? file : new File([file], 'import')],
    approve,
    progress,
    imported,
  );
}

export async function migrateNotionCsv(
  file: Blob,
  choose: ChooseColumns,
  approve: Approve,
  progress?: Progress,
  imported?: Imported,
) {
  return migrateSource(
    'notion',
    [file instanceof File ? file : new File([file], 'notion.csv')],
    approve,
    progress,
    imported,
    choose,
  );
}

export async function migrateMarkdown(
  files: readonly File[],
  approve: Approve,
  progress?: Progress,
  imported?: Imported,
) {
  return migrateSource('markdown', files, approve, progress, imported);
}

type Row = { key: string; card: Bookmark; groups: number[]; tags: string[]; skippedImages?: number };

// 選択外の同一URLからタイトルやタグが混ざらないように、重複をまとめる前に範囲を絞る。
// 元のカードは変更しない。何度選び直してもプレビューと確定時に同じ処理を使う。
function collect(rows: Row[], selected?: ReadonlySet<number>, withTags = true) {
  const fresh = new Map<string, Bookmark>();
  let repeated = 0,
    images = 0,
    skippedImages = 0,
    omittedTags = 0;
  for (const row of rows) {
    if (selected && !row.groups.some((id) => selected.has(id))) continue;
    let item = fresh.get(row.key);
    if (item) repeated++;
    else {
      item = { ...row.card, tags: withTags ? [...row.card.tags] : [] };
      fresh.set(row.key, item);
      images += item.attachments?.images.length ?? 0;
      skippedImages += row.skippedImages ?? 0;
    }
    if (withTags) omittedTags += addTags(item, row.tags);
  }
  const cards = [...fresh.values()];
  const samples = cards.slice(0, 4).map(({ title, tags }) => ({ title, tags: [...tags] }));
  return { cards, preview: { added: cards.length, repeated, omittedTags, images, skippedImages, samples } };
}

async function prepareMigration(
  parsed: ParsedMigration,
  kind: MigrationId,
  approve: Approve,
  progress?: Progress,
  imported?: Imported,
) {
  const entries: Entry[] = 'notes' in parsed ? parsed.notes : parsed.bookmarks;
  const grouping = migrationSource(kind).groupBy;
  const stats = {
    kind,
    total: entries.length + parsed.skipped + (parsed.oversized ?? 0),
    existing: 0,
    skipped: parsed.skipped,
    oversized: parsed.oversized ?? 0,
    resources: parsed.resources ?? 0,
    encrypted: parsed.encrypted ?? 0,
  };
  // 確認を終えるまで、カードの保存も共有先への送信も開始しない。
  const links = 'bookmarks' in parsed;
  const existing = await existingMigrationKeys(links);
  const rows: Row[] = [];
  const groups: MigrationGroup[] = [];
  const byKey = new Map<string | number, MigrationGroup>();
  // 同じ階層に同名や無名のフォルダーが並んでも、選択は別々に扱う。
  function group(names: string[], folderId?: number) {
    const key = folderId ?? JSON.stringify(names);
    let found = byKey.get(key);
    if (!found || grouping === 'files') {
      found = { id: groups.length, names, count: 0 };
      groups.push(found);
      byKey.set(key, found);
    }
    found.count++;
    return found.id;
  }
  for (let i = 0; i < entries.length; i += 32) {
    const batch = await Promise.all(
      entries.slice(i, i + 32).map(async (entry) => {
        if (
          entry.title.length > 2048 ||
          ('body' in entry ? entry.body.length : (entry.description?.length ?? 0)) > 100000
        ) {
          stats.oversized++;
          return;
        }
        try {
          const card = 'folders' in entry ? await linkCard(entry) : await noteCard(entry, kind);
          return { card, entry };
        } catch (error) {
          if (!(error instanceof UserError || error instanceof SyntaxError)) throw error;
          stats.skipped++;
        }
      }),
    );
    for (const row of batch) {
      if (!row) continue;
      const { card, entry } = row;
      const key = (links && savedLinkKey(card.url)) || card.id;
      if (existing.has(card.id) || existing.has(key)) {
        stats.existing++;
        continue;
      }
      if ('folders' in entry && (grouping === 'folders' || grouping === 'collections')) {
        rows.push({
          key,
          card,
          groups: [group(entry.folders, entry.folderId)],
          tags: [...entry.tags, ...entry.folders],
        });
      } else if ('fileName' in entry && entry.fileName && grouping === 'files') {
        rows.push({
          key,
          card,
          groups: [group([entry.fileName])],
          tags: entry.tags,
          skippedImages: entry.skippedImages,
        });
      } else {
        rows.push({
          key,
          card,
          groups: entry.tags.length ? entry.tags.map((tag) => group([tag])) : [group([])],
          tags: entry.tags,
        });
      }
    }
    progress?.('check', Math.min(i + 32, entries.length), entries.length);
  }
  const initial = collect(rows, undefined, kind !== 'markdown').preview;
  const choice = await approve({
    ...stats,
    ...initial,
    groups,
    hasMarkdownTags: kind === 'markdown' && rows.some((row) => row.tags.length > 0),
    preview: (selected, markdownTags) =>
      collect(rows, selected, kind !== 'markdown' || !!markdownTags).preview,
  });
  if (!choice) return;
  const { cards, preview } = collect(
    rows,
    choice.groups,
    choice.tags && (kind !== 'markdown' || !!choice.markdownTags),
  );
  if (!cards.length) return;
  const unselected = rows.length - cards.length - preview.repeated;

  const added = await addMigrationCards(cards, links, (n) => progress?.('restore', n, cards.length));
  if (added.length) {
    imported?.(added);
    notifyArticleChanges();
  }
  return {
    imported: added.length,
    skipped: stats.total - added.length - unselected,
    ...(unselected ? { unselected } : {}),
  };
}
