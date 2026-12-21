import assert from 'node:assert/strict';
import test from 'node:test';
import { detectMigrationCsv, parseMigrationCsv } from '../src/lib/migration-csv';

const raindrop = 'id,title,note,excerpt,url,folder,tags,created,cover,highlights,favorite';
const pocket = 'title,url,time_added,tags,status';

test('Raindrop.ioのコレクション階層・タグ・メモ・概要を読み、画像やハイライトは持ち込まない', () => {
  const csv =
    '\uFEFF' +
    raindrop +
    '\r\n' +
    '42,"図書館, ""本館""","午前\r\n午後","開館, 9時","https://books.example/?a=b,c",旅行/京都,"散歩, 読書 会, 散歩",2025-01-01T09:15:00+09:00,https://images.example/a,抜粋,1\r\n' +
    '43,別の記録,同一,同一,"https://books.example/?a=b,c",仕事,,2024-02-29T12:34:56.789Z,,,0\r\n';
  assert.equal(detectMigrationCsv(csv), 'raindrop');
  assert.deepEqual(parseMigrationCsv(csv), {
    kind: 'raindrop',
    bookmarks: [
      {
        url: 'https://books.example/?a=b,c',
        title: '図書館, "本館"',
        description: '午前\n午後\n\n開館, 9時',
        folders: ['旅行', '京都'],
        tags: ['散歩', '読書 会'],
        savedAt: '2025-01-01T00:15:00.000Z',
      },
      {
        url: 'https://books.example/?a=b,c',
        title: '別の記録',
        description: '同一',
        folders: ['仕事'],
        tags: [],
        savedAt: '2024-02-29T12:34:56.789Z',
      },
    ],
    skipped: 0,
  });
});

test('Raindrop.ioの短い見出しは列順・引用符に依存しない。日時が不明でもリンクを残す', () => {
  const head = '"Folder","URL","Title","Note","Tags","Created"';
  const csv = [
    head,
    ',http://art.example,絵,"<b>原文</b>",,1704067200',
    '旅,https://walk.example,,,,2023-02-29',
  ].join('\n');
  assert.equal(detectMigrationCsv(head), 'raindrop');
  assert.deepEqual(parseMigrationCsv(csv).bookmarks, [
    {
      url: 'http://art.example',
      title: '絵',
      description: '<b>原文</b>',
      folders: [],
      tags: [],
      savedAt: '2024-01-01T00:00:00.000Z',
    },
    { url: 'https://walk.example', title: '', tags: [], folders: ['旅'] },
  ]);
});

test('Pocketは縦棒でタグを分け、未読・アーカイブ両方を順序どおり残す', () => {
  const csv =
    pocket +
    '\n"Music, live",https://events.example,1704067200,"A,B|夏 祭り|A,B",unread\n\n,https://walk.example,0,,archive';
  assert.equal(detectMigrationCsv(csv), 'pocket');
  assert.deepEqual(parseMigrationCsv(csv), {
    kind: 'pocket',
    bookmarks: [
      {
        url: 'https://events.example',
        title: 'Music, live',
        tags: ['A,B', '夏 祭り'],
        folders: [],
        savedAt: '2024-01-01T00:00:00.000Z',
      },
      { url: 'https://walk.example', title: '', tags: [], folders: [] },
    ],
    skipped: 0,
  });
});

test('Pocketのcursor付きCSVで、値を別の列やメモへ混ぜない', () => {
  const csv =
    'title,url,time_added,cursor,tags,status\r\nA,https://example.org,1704067200,abc,tech|歴史|カ\u3099イド|ガイド,archive';
  assert.equal(detectMigrationCsv(csv), 'pocket');
  assert.deepEqual(parseMigrationCsv(csv).bookmarks, [
    {
      url: 'https://example.org',
      title: 'A',
      tags: ['tech', '歴史', 'ガイド'],
      folders: [],
      savedAt: '2024-01-01T00:00:00.000Z',
    },
  ]);
});

test('一般のURL一覧、パスワード、TrueFavのCSV、混在・重複した列は移行用に判定しない', () => {
  for (const head of [
    '',
    'url,title,tags',
    'name,url,username,password,note',
    'tweet_id,url,tags_json',
    pocket + ',"tweet_id"',
    raindrop + ',TWEET_ID',
    pocket + ',password',
    pocket + ',folder,created',
    pocket + ',URL',
    pocket + ',__proto__',
    raindrop + ',note',
    'url,title,time_added,tags',
    pocket.replaceAll(',', ';'),
    'id,title,url,highlights',
    'url,title,folder,tags,created,status',
  ]) {
    const csv = head + '\nA,https://example.org,1704067200,travel,archive';
    assert.equal(detectMigrationCsv(csv), undefined, head);
    assert.throws(() => parseMigrationCsv(csv), SyntaxError, head);
  }
});

test('実行可能なURL、認証情報、TrueFav内部のリンクなどを飛ばし、有効な行を残す', () => {
  const bad = [
    '',
    '//example.org/a',
    'javascript:alert(1)',
    'file:///sample',
    'data:text/plain',
    'https://user:pass@example.org/',
    'https://files.truefav.invalid./abc',
    'https://notes.truefav.invalid/x',
    '"https://example.org/\nother"',
    'https://example.org/' + 'x'.repeat(8192),
  ];
  const csv = [pocket, ...bad.map((url) => '例,' + url + ',1,,unread'), '正常,https://example.org,,,'].join(
    '\n',
  );
  assert.deepEqual(parseMigrationCsv(csv), {
    kind: 'pocket',
    bookmarks: [{ url: 'https://example.org', title: '正常', tags: [], folders: [] }],
    skipped: bad.length,
  });
});

test('CSV末尾の引用符・列数の破損や件数超過があれば、途中までの結果を返さない', () => {
  const start = pocket + '\n正常,https://example.org,1,,unread\n';
  for (const tail of [
    '列不足,https://example.org,1,',
    '列超過,https://example.org,1,,unread,2',
    '"未完,https://example.org,1,,unread',
    '"末尾"不正,https://example.org,1,,archive',
    'a"b,https://example.org,1,,archive',
    'x,,,,\n'.repeat(50_000),
  ]) {
    assert.throws(() => parseMigrationCsv(start + tail), SyntaxError);
  }
});
