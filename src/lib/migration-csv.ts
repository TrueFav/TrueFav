import type { parseBookmarksHtml } from './bookmarks-import';
import { IMPORT_CHAR_LIMIT, IMPORT_ROW_LIMIT } from './transfer';
import { safeUrl } from './validation';

type Link = ReturnType<typeof parseBookmarksHtml>['bookmarks'][number];
export type MigrationCsvKind = 'raindrop' | 'pocket';

// URL列だけでは判定しない。TrueFav自身のCSVやパスワード管理用のCSVを取り込まないため、
// 各サービスの保存一覧にある列だけを受け付ける。列の並びは問わない。
const common = ['url', 'title', 'tags'];
const raindrop = [...common, 'folder', 'created'];
const pocket = [...common, 'time_added', 'status'];
const raindropFields = new Set([...raindrop, 'id', 'note', 'excerpt', 'cover', 'highlights', 'favorite']);
const pocketFields = new Set([...pocket, 'cursor']);

function header(text: string) {
  const head = text.slice(0, 4096);
  const line = /^\uFEFF?[\r\n]*([^\r\n]+)/.exec(head);
  if (!line || (line[0].length === head.length && text.length > head.length)) return;
  const fields = line[1].split(',').map((name) =>
    name
      .trim()
      .toLowerCase()
      .replace(/^"([a-z_]+)"$/, '$1'),
  );
  const names = new Set(fields);
  if (names.size !== fields.length || names.has('tweet_id')) return;
  const matches = (required: string[], allowed: Set<string>) =>
    required.every((name) => names.has(name)) && fields.every((name) => allowed.has(name));
  let kind: MigrationCsvKind;
  if (matches(raindrop, raindropFields)) kind = 'raindrop';
  else if (matches(pocket, pocketFields)) kind = 'pocket';
  else return;
  return { kind, fields, offset: line[0].length };
}

export function detectMigrationCsv(text: string): MigrationCsvKind | undefined {
  return header(text)?.kind;
}

// ヘッダーで確定した列数を超えた時点で止める。巨大な行をカンマで一括分割しない。
// 引用符内の改行と二重引用符を扱い、列ずれや閉じ忘れがあればファイル全体を中止する。
function* rows(text: string, pos: number, width?: number) {
  const plain = /[^",\r\n]*/y;
  while (pos < text.length) {
    if (text[pos] === '\r' || text[pos] === '\n') {
      pos++;
      continue;
    }
    const row: string[] = [];
    for (;;) {
      if (row.length >= (width ?? 128)) throw new SyntaxError();
      if (text[pos] === '"') {
        const start = ++pos;
        for (;;) {
          const end = text.indexOf('"', pos);
          if (end < 0) throw new SyntaxError();
          pos = end + 1;
          if (text[pos] !== '"') {
            row.push(text.slice(start, end).replaceAll('""', '"').replace(/\r\n?/g, '\n'));
            break;
          }
          pos++;
        }
      } else {
        plain.lastIndex = pos;
        row.push(plain.exec(text)![0]);
        pos = plain.lastIndex;
      }
      if (text[pos] !== ',') break;
      pos++;
    }
    if ((width && row.length !== width) || (pos < text.length && text[pos] !== '\r' && text[pos] !== '\n'))
      throw new SyntaxError();
    yield row;
  }
}

export interface NotionColumns {
  url: number;
  title?: number;
  tags?: number;
  note?: number;
}

// Notionの列名は利用者が決める。自動判定の対象にせず、専用の入口で明示的に割り当てる。
// 先頭行は単一行のUTF-8、最大128列。パスワードなどのエクスポートの誤選択はここで止める。
function notionHeader(text: string) {
  if (text.length > IMPORT_CHAR_LIMIT) throw new SyntaxError();
  const end = text.slice(0, 8192).search(/[\r\n]/);
  if (end < 1) throw new SyntaxError();
  const [head] = rows(text.slice(0, end), text.startsWith('\uFEFF') ? 1 : 0);
  if (!head) throw new SyntaxError();
  const names = head.map((name) => name.trim());
  const lower = names.map((name) => name.normalize('NFKC').toLowerCase());
  if (
    new Set(lower).size !== names.length ||
    lower.some(
      (name) =>
        !name ||
        name.length > 200 ||
        /password|passphrase|passcode|secret.?key|one.?time.?password|totp|パスワード|パスフレーズ|暗証番号|비밀번호|암호|密码|密碼|[\u0000-\u001f\u007f]/.test(
          name,
        ),
    )
  )
    throw new SyntaxError();
  return { names, offset: end };
}

export function notionColumnNames(text: string) {
  return notionHeader(text).names;
}

export function parseNotionCsv(text: string, mapping: NotionColumns) {
  const { names, offset } = notionHeader(text);
  const fields = names.map(() => '');
  for (const name of ['url', 'title', 'tags', 'note'] as const) {
    const index = mapping[name];
    if (index === undefined && name !== 'url') continue;
    if (index === undefined || !Number.isInteger(index) || fields[index] !== '') throw new SyntaxError();
    fields[index] = name;
  }
  return parseLinks(text, fields, offset, 'notion');
}

function savedDate(value: string) {
  if (/^(?:\d{1,10}|\d{13})$/.test(value) && Number(value) > 0)
    return new Date(Number(value) * (value.length === 13 ? 1 : 1000)).toISOString();
  // 不正な日付を翌月に繰り上げたり、端末のタイムゾーンで読み替えたりしない。
  if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value)) return;
  const day = value.slice(0, 10);
  const time = Date.parse(value);
  if (Number.isFinite(time) && new Date(day).toISOString().slice(0, 10) === day)
    return new Date(time).toISOString();
}

function parts(value: string, separator: string, limit: number) {
  const list = value.split(separator, limit + 1);
  if (list.length > limit) throw new SyntaxError();
  return list.map((s) => s.trim()).filter(Boolean);
}

export function parseMigrationCsv(text: string) {
  const info = header(text);
  if (!info || text.length > IMPORT_CHAR_LIMIT) throw new SyntaxError();
  const { fields, kind, offset } = info;
  return parseLinks(text, fields, offset, kind);
}

function parseLinks<K extends MigrationCsvKind | 'notion'>(
  text: string,
  fields: string[],
  offset: number,
  kind: K,
) {
  const bookmarks: Link[] = [];
  let skipped = 0;
  for (const row of rows(text, offset, fields.length)) {
    if (bookmarks.length + skipped >= IMPORT_ROW_LIMIT) throw new SyntaxError();
    const field = (name: string) => {
      const index = fields.indexOf(name);
      return index < 0 ? '' : row[index].trim();
    };
    const url = field('url');
    if (
      !/^https?:\/\//i.test(url) ||
      /[\u0000-\u001f\u007f]/.test(url) ||
      !safeUrl(url) ||
      new URL(url).hostname.replace(/\.$/, '') === 'files.truefav.invalid'
    ) {
      skipped++;
      continue;
    }
    // Pocketはタグ別に選ぶ。同じ表記はENEXと同様に1つにまとめ、保存時の上限で選択肢を切らない。
    const tags = parts(field('tags'), kind === 'pocket' ? '|' : ',', IMPORT_ROW_LIMIT);
    const link: Link = {
      url,
      title: field('title'),
      tags: [...new Set(tags.map((tag) => tag.normalize('NFC')))],
      folders: parts(field('folder'), '/', 256),
    };
    const savedAt = savedDate(field(kind === 'pocket' ? 'time_added' : 'created'));
    if (savedAt) link.savedAt = savedAt;
    // 画像・ハイライト・状態フラグは移さない。メモと概要が同文のときは一度だけ残す。
    const description = [...new Set([field('note'), field('excerpt')].filter(Boolean))].join('\n\n');
    if (description) link.description = description;
    bookmarks.push(link);
  }
  return { kind, bookmarks, skipped };
}
