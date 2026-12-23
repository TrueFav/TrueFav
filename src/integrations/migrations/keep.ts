import { uiText } from '../../lib/i18n';
import { UserError } from '../../lib/user-error';
import type { ImportedNote, MigrationSource } from './source';

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function date(value: unknown) {
  const n = typeof value === 'string' && /^\d{1,17}$/.test(value) ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n <= 0) return;
  return new Date(Math.floor(n / 1000)).toISOString();
}

function plain(value: unknown) {
  if (typeof value !== 'string' || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(value))
    throw new SyntaxError();
  return value.replace(/\r\n?/g, '\n');
}

// 1件ごとのTakeout JSONだけを受け付ける。HTML、添付パス、共同編集者などは使わない。
function keepNote(raw: unknown): ImportedNote | undefined {
  if (!object(raw) || (raw.isTrashed !== undefined && raw.isTrashed !== false)) return;
  const created = date(raw.createdTimestampUsec);
  if (!created) return;
  const parts = [];
  if (raw.textContent !== undefined) parts.push(plain(raw.textContent));
  if (raw.listContent !== undefined) {
    if (!Array.isArray(raw.listContent) || raw.listContent.length > 20000) return;
    for (const item of raw.listContent) {
      if (!object(item) || typeof item.isChecked !== 'boolean') return;
      const text = plain(item.text);
      if (text.trim()) parts.push((item.isChecked ? '- [x] ' : '- [ ] ') + text);
    }
  }
  const body = parts.join('\n').trim();
  if (!body) return;
  const title = raw.title === undefined ? '' : plain(raw.title).trim();
  const tags = new Set<string>();
  if (raw.labels !== undefined) {
    if (!Array.isArray(raw.labels) || raw.labels.length > 1000) return;
    for (const label of raw.labels) {
      if (!object(label)) return;
      const name = plain(label.name).trim().normalize('NFC');
      if (name) tags.add(name);
    }
  }
  return {
    title,
    body,
    created,
    updated: date(raw.userEditedTimestampUsec),
    tags: [...tags],
    identity: [String(raw.createdTimestampUsec), title, body],
  };
}

export const keep: MigrationSource = {
  notices: () => [
    uiText(
      '本文とチェックリストを文字で保存します。ラベルはタグになります。ゴミ箱、添付ファイル、リマインダーは取り込みません。',
      'Text and checklists are saved as plain text. Labels become tags. Trash, attachments and reminders are excluded.',
    ),
  ],
  accept: '.json,application/json',
  multiple: true,
  groupBy: 'notes',
  label: () => uiText('Google Keepからメモを取り込む', 'Import notes from Google Keep'),
  hint: () =>
    uiText(
      'Google TakeoutのZIPを展開し、Keepフォルダー内のJSONを選びます。1ファイル2 MB、1回に1,000件、合計50 MBまでです。',
      'Unzip Google Takeout and select JSON files in the Keep folder. Choose up to 1,000 files (2 MB each, 50 MB total).',
    ),
  async read(files) {
    if (files.length > 1000 || files.reduce((sum, file) => sum + file.size, 0) > 50_000_000)
      throw new UserError(keep.hint());
    const notes: ImportedNote[] = [];
    let skipped = 0;
    for (const file of files) {
      if (!/\.json$/i.test(file.name) || file.size > 2_000_000) {
        skipped++;
        continue;
      }
      try {
        const content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
        const note = keepNote(JSON.parse(content));
        if (note) notes.push(note);
        else skipped++;
      } catch {
        // 失敗したファイルのパスやJSONを表示せず、ほかのメモの確認を続ける。
        skipped++;
      }
    }
    return { notes, skipped };
  },
};
