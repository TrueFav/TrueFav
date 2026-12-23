import { uiText } from '../../lib/i18n';
import { readMigrationText } from '../../lib/migration-file';
import type { MigrationSource } from './source';

// 登録していない開発用の例。架空形式の1ファイルにつき1件のメモを読み取る。
export const example: MigrationSource = {
  accept: '.example',
  detect: { extensions: ['.example'] },
  groupBy: 'notes',
  label: () => uiText('メモを取り込む', 'Import notes'),
  hint: () => uiText('ファイルを選んで取り込む', 'Choose file to import'),
  async read([file]) {
    const value = JSON.parse(await readMigrationText(file, false));
    if (
      value?.format !== 'example-note-v1' ||
      typeof value.title !== 'string' ||
      typeof value.text !== 'string' ||
      !value.text.trim()
    )
      throw new SyntaxError();
    return {
      notes: [
        {
          title: value.title,
          body: value.text,
          tags: [],
          identity: [value.title, value.text],
        },
      ],
      skipped: 0,
    };
  },
};
