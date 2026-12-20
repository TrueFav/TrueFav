import { bookmarkId, createBookmark } from './bookmark';
import { parseBookmarksHtml } from './bookmarks-import';
import { parseEnex } from './enex-import';
import { readMigrationText } from './migration-file';
import { noteUrl } from './note-url';
import { existingCardIds, notifyArticleChanges, restoreBatch } from './repository';
import { normalizePost } from './validation';
import { UserError } from './user-error';
import type { Bookmark } from './types';
import { InterruptedRestore } from './backup';

type EnexNote = ReturnType<typeof parseEnex>['notes'][number];
type Link = ReturnType<typeof parseBookmarksHtml>['bookmarks'][number];

export interface MigrationSummary {
  kind: 'enex' | 'bookmarks';
  total: number;
  added: number;
  existing: number;
  repeated: number;
  skipped: number;
  resources: number;
  encrypted: number;
  omittedTags: number;
  oversized: number;
  samples: Pick<Bookmark, 'title' | 'tags'>[];
}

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
  const hex = (await bookmarkId('truefav:enex:1:' + JSON.stringify(key))).slice(4);
  const url = noteUrl(
    [
      hex.slice(0, 8),
      hex.slice(8, 12),
      '4' + hex.slice(13, 16),
      '8' + hex.slice(17, 20),
      hex.slice(20, 32),
    ].join('-'),
  );
  const savedAt = entry.created || entry.updated || new Date().toISOString();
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
  kind: MigrationSummary['kind'],
  approve: (summary: MigrationSummary) => Promise<{ tags: boolean } | undefined>,
  progress?: (phase: 'check' | 'restore', count: number, total: number) => void,
) {
  const text = await readMigrationText(file, kind === 'enex');
  const parsed = kind === 'enex' ? parseEnex(text) : parseBookmarksHtml(text);
  const entries = 'notes' in parsed ? parsed.notes : parsed.bookmarks;
  const stats: MigrationSummary = {
    kind,
    total: entries.length + parsed.skipped,
    added: 0,
    existing: 0,
    repeated: 0,
    skipped: parsed.skipped,
    oversized: 0,
    omittedTags: 0,
    resources: 'resources' in parsed ? parsed.resources : 0,
    encrypted: 'encrypted' in parsed ? parsed.encrypted : 0,
    samples: [],
  };
  // 確認を終えるまで、カードの保存も共有先への送信も開始しない。
  const existing = await existingCardIds();
  const fresh = new Map<string, Bookmark>();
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
          const card = 'body' in entry ? await enexCard(entry) : await linkCard(entry);
          return { card, entry };
        } catch (error) {
          if (!(error instanceof UserError || error instanceof SyntaxError)) throw error;
          if ('body' in entry && entry.sourceUrl && entry.sourceUrl.length + entry.body.length + 2 > 100000)
            stats.oversized++;
          else stats.skipped++;
        }
      }),
    );
    for (const row of batch) {
      if (!row) continue;
      const { card, entry } = row;
      if (existing.has(card.id)) {
        stats.existing++;
        continue;
      }
      const first = fresh.get(card.id);
      if (first) stats.repeated++;
      else fresh.set(card.id, card);
      stats.omittedTags += addTags(
        first ?? card,
        'folders' in entry ? [...entry.tags, ...entry.folders] : entry.tags,
      );
    }
    progress?.('check', Math.min(i + 32, entries.length), entries.length);
  }
  const cards = [...fresh.values()];
  stats.added = cards.length;
  stats.samples = cards.slice(0, 4).map(({ title, tags }) => ({ title, tags: [...tags] }));
  const choice = await approve(stats);
  if (!choice || !cards.length) return;

  // restoreBatch はID昇順を前提とし、確認中に追加・削除されたIDも書き込み時に再確認する。
  cards.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  let imported = 0;
  try {
    for (let i = 0; i < cards.length; i += 32) {
      const chunk = cards.slice(i, i + 32);
      const result = await restoreBatch(
        chunk.map((post) => ({ post: choice.tags ? post : { ...post, tags: [] } })),
      );
      imported += result.imported;
      progress?.('restore', i + chunk.length, cards.length);
    }
    return { imported, skipped: stats.total - imported };
  } catch (error) {
    if (imported) throw new InterruptedRestore(imported, 0);
    throw error;
  } finally {
    if (imported) notifyArticleChanges();
  }
}
