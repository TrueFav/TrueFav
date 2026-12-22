import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { csvFormat } from '../src/integrations/formats/csv';
import { exampleFormat } from '../src/integrations/formats/example';
import type { TransferFormat } from '../src/integrations/formats/format';
import { jsonFormat } from '../src/integrations/formats/json';
import { createTransfer, IMPORT_CHAR_LIMIT, IMPORT_ROW_LIMIT } from '../src/lib/transfer';
import { currentLanguage, languages, setLanguage } from '../src/lib/i18n';
import type { Post } from '../src/lib/types';

const time = '2025-02-03T00:00:00.000Z';
const card: Post = {
  kind: 'post',
  id: '1234567890123456789',
  text: '本文',
  memo: 'メモ',
  author: { name: 'テスト', handle: 'test' },
  url: 'https://x.com/test/status/1234567890123456789',
  postedAt: null,
  savedAt: time,
  updatedAt: time,
  media: [],
  links: [],
  tags: ['空白 あり'],
  source: 'manual',
};

test('登録がないときは他の形式での読み込みを試さず、JSONL は本体に任せる', () => {
  const empty = createTransfer([]);
  assert.throws(() => empty.exportData([card], 'json'));
  assert.throws(() => empty.parseImport(jsonFormat.encode([card]), 'json'));

  const jsonOnly = createTransfer([
    jsonFormat,
    ...['jsonl', 'htm', 'html', 'enex'].map((extension) => ({ ...csvFormat, extension })),
    jsonFormat,
  ]);
  assert.deepEqual(jsonOnly.formats, [jsonFormat]);
  assert.equal(jsonOnly.formatForFile('test.cards.JSON'), jsonFormat);
  for (const name of ['cards', 'json', 'cards.jsonl', 'cards.csv', 'cards.json.bak'])
    assert.throws(() => jsonOnly.formatForFile(name));
  assert.throws(() => jsonOnly.parseImport(csvFormat.encode([card]), 'csv'));
  assert.throws(() => createTransfer([csvFormat]).formatForFile('cards.json'));
});

test('どの形式もゴミ箱・削除済みのカードを渡さず、書き出したカードを取り込める', () => {
  const cards = [card, { ...card, id: '2', trashedAt: time }, { ...card, id: '3', deletedAt: time }];
  for (const format of [jsonFormat, csvFormat, exampleFormat]) {
    const transfer = createTransfer([format]);
    const text = transfer.exportData(cards, format.extension);
    assert.equal(format.decode(text).length, 1);
    const result = transfer.parseImport(text, format.extension);
    assert.equal(result.skipped, 0);
    assert.equal(result.posts[0].id, card.id);
    assert.equal(result.posts[0].memo, card.memo);
    assert.deepEqual(result.posts[0].tags, card.tags);
  }
});

test('ひな形にも取り込みの上限とカードごとの検査が適用される', () => {
  const transfer = createTransfer([exampleFormat]);
  const data = JSON.parse(transfer.exportData([card], 'tfcards'));
  data.cards.push(null);
  assert.equal(transfer.parseImport(JSON.stringify(data), 'tfcards').skipped, 1);
  assert.throws(() => transfer.parseImport('{}', 'tfcards'));

  // サイズは変換前、件数は変換後かつカード検査前に確認する。
  assert.throws(() => transfer.parseImport(' '.repeat(IMPORT_CHAR_LIMIT + 1), 'tfcards'), /2,500/);
  data.cards = Array(IMPORT_ROW_LIMIT + 1).fill(null);
  assert.throws(() => transfer.parseImport(JSON.stringify(data), 'tfcards'), /50,000/);
});

test('登録を変えると書き出し・取り込みの案内が切り替わり、JSONL の警告と操作は残る', async (t) => {
  const window = new Window();
  const previousLanguage = currentLanguage();
  for (const key of ['document', 'location'] as const) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value: window[key] });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  t.after(() => {
    setLanguage(previousLanguage);
    return window.happyDOM.close();
  });

  const { backupControls } = await import('../src/ui/transfer-panel');
  const view = { async refresh() {}, render() {}, renderGrid() {} };
  function render(registry: TransferFormat[]) {
    const panel = document.createElement('div');
    backupControls(panel, view, createTransfer(registry));
    return panel;
  }

  setLanguage('ja');
  const standard = render([jsonFormat, csvFormat]);
  assert.equal(
    standard.querySelector<HTMLInputElement>('.upload-area input')?.accept,
    '.tfbackup,.jsonl,.html,.htm,.enex,.json,.csv,text/html,application/json,text/csv',
  );
  assert.equal(
    standard.querySelector('.upload-area input')?.getAttribute('aria-label'),
    '取り込む.tfbackup・JSONL・HTML・ENEX・JSON・CSVファイル',
  );
  assert.match(standard.textContent!, /JSON・CSVは添付画像を含み/);
  assert.match(standard.textContent!, /暗号化されない/);
  assert.match(standard.textContent!, /本文を含めてバックアップ/);

  for (const language of Object.keys(languages)) {
    setLanguage(language);
    const empty = render([]);
    assert.equal(
      empty.querySelector<HTMLInputElement>('.upload-area input')?.accept,
      '.tfbackup,.jsonl,.html,.htm,.enex,.csv,text/html,text/csv',
    );
    assert.match(empty.querySelector('.upload-area span')?.textContent ?? '', /JSONL.*HTML.*ENEX/);
    assert.equal(empty.querySelector('.export-actions'), null);
    // 暗号化バックアップ、JSONLとその閲覧用HTMLは追加のデータ交換形式を外しても使える。
    assert.equal(empty.querySelectorAll('.backup-actions button').length, 3);
    assert.ok(empty.querySelector('.backup-actions .primary#export-encrypted-backup'));
    // 交換形式の登録を外しても移行元の選択とバックアップ検査は使える。
    const source = empty.querySelector<HTMLSelectElement>('#migration-source')!;
    for (const id of ['markdown', 'hatena', 'notion', 'keep'])
      assert.ok(source.querySelector('option[value="' + id + '"]'));
    source.value = 'markdown';
    source.dispatchEvent(new window.Event('change') as unknown as Event);
    assert.ok(empty.querySelector('button#import-markdown + input[multiple]'));
    assert.equal(empty.querySelectorAll('.migration-import button').length, 1);
    assert.equal(empty.querySelectorAll('.backup-inspection button').length, 1);
    // 他サービスのCSV移行はTrueFavのCSV交換形式を無効にしても利用できる。
    assert.doesNotMatch(empty.querySelector('.upload-area')!.textContent!, /JSON(?!L)/);
    assert.match(empty.textContent!, /Raindrop\.io.*Pocket/);
    assert.match(empty.querySelector('.upload-area span')!.textContent!, /CSV/);

    for (const format of [jsonFormat, csvFormat, exampleFormat]) {
      const panel = render([format]);
      const file = panel.querySelector<HTMLInputElement>('.upload-area input')!;
      assert.equal(
        file.accept,
        format === csvFormat
          ? '.tfbackup,.jsonl,.html,.htm,.enex,.csv,text/html,text/csv'
          : '.tfbackup,.jsonl,.html,.htm,.enex,.' +
              format.extension +
              ',.csv,text/html,' +
              format.mimeType.split(';')[0] +
              ',text/csv',
      );
      assert.ok(file.getAttribute('aria-label')?.includes(format.label));
      assert.ok(panel.querySelector('.export-actions button')?.textContent?.includes(format.label));
      if (format !== jsonFormat) {
        assert.doesNotMatch(panel.querySelector('.upload-area')!.textContent!, /JSON(?!L)/);
        assert.doesNotMatch(panel.querySelector('.export-actions')!.textContent!, /JSON(?!L)/);
      }
      if (format !== csvFormat)
        assert.doesNotMatch(panel.querySelector('.export-actions')!.textContent!, /CSV/);
    }
  }
});
