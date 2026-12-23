import { parseEnex } from '../../lib/enex-import';
import { uiText } from '../../lib/i18n';
import { readMigrationText } from '../../lib/migration-file';
import type { MigrationSource } from './source';

function memoWithSource(body: string, sourceUrl?: string) {
  if (!sourceUrl || body.split('\n').includes(sourceUrl)) return body;
  return body ? body + '\n\n' + sourceUrl : sourceUrl;
}

export const enex: MigrationSource = {
  notices: () => [
    uiText(
      '本文をプレーンテキストで保存し、元のURLがあれば末尾に残します。添付ファイルと暗号化部分は除きます。',
      'Notes are saved as plain text with the source URL when available. Attachments and encrypted sections are excluded.',
    ),
  ],
  accept: '.enex',
  detect: { extensions: ['.enex'] },
  groupBy: 'notes',
  label: () => uiText('Evernoteからメモを取り込む', 'Import notes from Evernote'),
  hint: () =>
    uiText(
      'Evernoteから書き出したENEXを選びます。タグごとに選べます。',
      'Choose an ENEX export from Evernote. You can select tags.',
    ),
  async read([file]) {
    const parsed = parseEnex(await readMigrationText(file, true));
    const notes = parsed.notes.map((note) => {
      const body = memoWithSource(note.body, note.sourceUrl);
      // 旧版で取り込んだメモと照合するため、GUIDがない場合は元URLを補った後の本文を使う。
      const identity = note.guid ? ['guid', note.guid] : ['content', note.created, note.title, body];
      return { ...note, body, identity };
    });
    return { ...parsed, notes };
  },
};
