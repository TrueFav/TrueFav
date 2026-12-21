import { bookmarkId, createBookmark } from './bookmark';
import { parseBookmarksHtml, parseHatenaBookmarks } from './bookmarks-import';
import { parseEnex } from './enex-import';
import { parseMarkdownFiles } from './markdown-import';
import {
  notionColumnNames,
  parseMigrationCsv,
  parseNotionCsv,
  type MigrationCsvKind,
  type NotionColumns,
} from './migration-csv';
import { readMigrationText } from './migration-file';
import { noteUrl } from './note-url';
import { addMigrationCards, existingMigrationKeys, notifyArticleChanges } from './repository';
import { savedLinkKey } from './saved-link';
import { normalizePost } from './validation';
import { UserError } from './user-error';
import type { Bookmark } from './types';

type EnexNote = ReturnType<typeof parseEnex>['notes'][number];
type Link = ReturnType<typeof parseBookmarksHtml>['bookmarks'][number];
type MarkdownNote = Awaited<ReturnType<typeof parseMarkdownFiles>>['notes'][number];
type Entry = Link | EnexNote | MarkdownNote;

interface Preview {
  added: number;
  repeated: number;
  omittedTags: number;
  samples: Pick<Bookmark, 'title' | 'tags'>[];
}
export interface MigrationGroup {
  id: number;
  names: string[];
  count: number;
}
export interface MigrationSummary extends Preview {
  kind: 'enex' | 'bookmarks' | 'markdown' | 'hatena' | 'notion' | MigrationCsvKind;
  groups: MigrationGroup[];
  preview(selected: ReadonlySet<number>): Preview;
  total: number;
  existing: number;
  skipped: number;
  resources: number;
  encrypted: number;
  oversized: number;
}
export interface MigrationChoice {
  tags: boolean;
  groups?: ReadonlySet<number>;
}
type Approve = (summary: MigrationSummary) => Promise<MigrationChoice | undefined>;
type Progress = (phase: 'check' | 'restore', count: number, total: number) => void;
type Imported = (cards: Bookmark[]) => void;

// タイトルや本文が同じでも、作成時刻や元のリンクが異なるノートは別に扱う。
// ENEXには通常GUIDがない。同じファイルでの再試行に備え、内容から安定した内部キーを得る。
async function enexCard(entry: EnexNote): Promise<Bookmark> {
  const memo = [
    entry.body,
    entry.sourceUrl && !entry.body.split('\n').includes(entry.sourceUrl) ? entry.sourceUrl : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  const key = entry.guid ? ['guid', entry.guid] : ['content', entry.created, entry.title, memo];
  return noteCard(entry, memo, 'truefav:enex:1:' + JSON.stringify(key));
}

async function noteCard(entry: EnexNote | MarkdownNote, memo: string, identity: string): Promise<Bookmark> {
  const hex = (await bookmarkId(identity)).slice(4);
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
    memo,
    savedAt,
    updatedAt: entry.updated || savedAt,
  });
  if (card.kind !== 'bookmark') throw new SyntaxError();
  return card;
}

function makeCard(entry: Entry) {
  if ('folders' in entry) return linkCard(entry);
  if (!('fileName' in entry)) return enexCard(entry);
  // コピー日時が変わっても同じ原稿は重ねない。編集した原稿は以前のメモを上書きしない。
  return noteCard(
    entry,
    entry.body,
    'truefav:markdown:1:' + JSON.stringify([entry.originalTitle ?? entry.title, entry.body.trim()]),
  );
}

async function linkCard(entry: Link) {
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

export async function migrateLibrary(
  file: Blob,
  kind: 'enex' | 'bookmarks' | 'csv' | 'hatena',
  approve: Approve,
  progress?: Progress,
  imported?: Imported,
) {
  const text = await readMigrationText(file, kind === 'enex');
  if (kind === 'csv') {
    const parsed = parseMigrationCsv(text);
    return prepareMigration(parsed.bookmarks, parsed.kind, parsed, approve, progress, imported);
  }
  if (
    kind === 'bookmarks' &&
    /<title>\s*(?:はてなブックマーク|hatena(?:::|\s+)bookmark)/i.test(text.slice(0, 4096))
  )
    kind = 'hatena';
  const parsed =
    kind === 'enex'
      ? parseEnex(text)
      : kind === 'hatena'
        ? parseHatenaBookmarks(text)
        : parseBookmarksHtml(text, { includeFolderIds: true });
  return prepareMigration(
    'notes' in parsed ? parsed.notes : parsed.bookmarks,
    kind,
    parsed,
    approve,
    progress,
    imported,
  );
}

export async function migrateNotionCsv(
  file: Blob,
  choose: (names: string[]) => Promise<NotionColumns | undefined>,
  approve: Approve,
  progress?: Progress,
  imported?: Imported,
) {
  const text = await readMigrationText(file, false);
  const columns = await choose(notionColumnNames(text));
  if (!columns) return;
  const parsed = parseNotionCsv(text, columns);
  return prepareMigration(parsed.bookmarks, 'notion', parsed, approve, progress, imported);
}

export async function migrateMarkdown(
  files: readonly File[],
  approve: Approve,
  progress?: Progress,
  imported?: Imported,
) {
  const parsed = await parseMarkdownFiles(files);
  return prepareMigration(parsed.notes, 'markdown', parsed, approve, progress, imported);
}

type Row = { key: string; card: Bookmark; groups: number[]; tags: string[] };

// 選択外の同一URLからタイトルやタグが混ざらないように、重複をまとめる前に範囲を絞る。
// 元のカードは変更しない。何度選び直してもプレビューと確定時に同じ処理を使う。
function collect(rows: Row[], selected?: ReadonlySet<number>) {
  const fresh = new Map<string, Bookmark>();
  let repeated = 0,
    omittedTags = 0;
  for (const row of rows) {
    if (selected && !row.groups.some((id) => selected.has(id))) continue;
    let item = fresh.get(row.key);
    if (item) repeated++;
    else {
      item = { ...row.card, tags: [...row.card.tags] };
      fresh.set(row.key, item);
    }
    omittedTags += addTags(item, row.tags);
  }
  const cards = [...fresh.values()];
  const samples = cards.slice(0, 4).map(({ title, tags }) => ({ title, tags: [...tags] }));
  return { cards, preview: { added: cards.length, repeated, omittedTags, samples } };
}

async function prepareMigration(
  entries: Entry[],
  kind: MigrationSummary['kind'],
  parsed: { skipped: number; oversized?: number; resources?: number; encrypted?: number },
  approve: Approve,
  progress?: Progress,
  imported?: Imported,
) {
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
  const links = kind !== 'enex' && kind !== 'markdown';
  const existing = await existingMigrationKeys(links);
  const rows: Row[] = [];
  const groups: MigrationGroup[] = [];
  const byKey = new Map<string | number, MigrationGroup>();
  // 同じ階層に同名や無名のフォルダーが並んでも、選択は別々に扱う。
  function group(names: string[], folderId?: number) {
    const key = folderId ?? JSON.stringify(names);
    let found = byKey.get(key);
    if (!found || kind === 'markdown') {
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
          const card = await makeCard(entry);
          return { card, entry };
        } catch (error) {
          if (!(error instanceof UserError || error instanceof SyntaxError)) throw error;
          if (
            'sourceUrl' in entry &&
            entry.sourceUrl &&
            entry.sourceUrl.length + entry.body.length + 2 > 100000
          )
            stats.oversized++;
          else stats.skipped++;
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
      if ('folders' in entry && (kind === 'bookmarks' || kind === 'raindrop')) {
        rows.push({
          key,
          card,
          groups: [group(entry.folders, entry.folderId)],
          tags: [...entry.tags, ...entry.folders],
        });
      } else if ('fileName' in entry) {
        rows.push({ key, card, groups: [group([entry.fileName])], tags: [] });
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
  const initial = collect(rows).preview;
  const choice = await approve({
    ...stats,
    ...initial,
    groups,
    preview: (selected) => collect(rows, selected).preview,
  });
  if (!choice) return;
  const { cards, preview } = collect(rows, choice.groups);
  if (!cards.length) return;
  const unselected = rows.length - cards.length - preview.repeated;

  if (!choice.tags) for (const card of cards) card.tags = [];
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
