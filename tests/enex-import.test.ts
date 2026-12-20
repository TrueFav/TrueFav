import assert from 'node:assert/strict';
import test from 'node:test';
import { parseEnex } from '../src/lib/enex-import';

const file = (notes: string) => '<en-export>' + notes + '</en-export>';
const note = (body: string, extra = '') =>
  '<note><content><![CDATA[<en-note>' + body + '</en-note>]]></content>' + extra + '</note>';

test('ENEXの各ノートからタイトル、タグ、作成・更新日時、元URLと本文を取り出す', () => {
  const result = parseEnex(
    '\uFEFF' +
      `<?xml version="1.0" encoding="UTF-8"?>
    <!DOCTYPE en-export SYSTEM "http://xml.evernote.com/pub/evernote-export4.dtd">
    <en-export export-date="20251220T010101Z" application="Evernote">
      <!-- <note><title>対象外</title></note> -->
      <note>
        <title> 保存 &amp; &#x1F4DA; </title>
        <content><![CDATA[<?xml version='1.0' encoding='UTF-8' standalone='no'?>
          <!DOCTYPE en-note SYSTEM 'https://xml.evernote.com/pub/enml2.dtd'>
          <en-note>
            <h2>今日の予定</h2>
            <div><en-todo checked="true"/>本を<b>返す</b></div>
            <div><en-todo/>明日の&nbsp;準備<br/>休憩&#33;</div>
            <div><br/></div>
            <p><a href="https://example.org/book?a=1&amp;b=2"><i>本の一覧</i></a></p>
          </en-note>]]></content>
        <created>20240229T153000Z</created>
        <updated>20250203T040506Z</updated>
        <tag> 仕事 </tag><tag>読書 記録</tag><tag>仕事</tag><tag/>
        <note-attributes><source-url>https://example.org/?a=1&amp;b=2</source-url></note-attributes>
        <guid>fa8cf5b5-b215-48e3-bc41-49684c459f46</guid>
      </note>
      <note>
        <title><![CDATA[2 < 3]]></title>
        <content>&lt;en-note&gt;2 &amp;lt; 3&lt;/en-note&gt;</content>
        <created>20230229T100000Z</created><updated>不明</updated>
      </note>
    </en-export>`,
  );
  assert.deepEqual(result, {
    notes: [
      {
        title: '保存 & 📚',
        body: '今日の予定\n[x] 本を返す\n[ ] 明日の 準備\n休憩!\n\n本の一覧 (https://example.org/book?a=1&b=2)',
        tags: ['仕事', '読書 記録'],
        sourceUrl: 'https://example.org/?a=1&b=2',
        created: '2024-02-29T15:30:00.000Z',
        updated: '2025-02-03T04:05:06.000Z',
        guid: 'fa8cf5b5-b215-48e3-bc41-49684c459f46',
      },
      { title: '2 < 3', body: '2 < 3', tags: [] },
    ],
    resources: 0,
    encrypted: 0,
    skipped: 0,
  });
});

test('添付本体と暗号化部分は数だけ残し、本文も元URLも残らないノートは除く', () => {
  const media = '<en-media type="image/png" hash="a"/>';
  const hidden = '<en-crypt hint="秘密">暗号文</en-crypt>';
  const data =
    '<resource><data encoding="base64">QUJD</data><resource-attributes><source-url>https://example.org</source-url></resource-attributes></resource>';
  const source = '<note-attributes><source-url>http://example.org/page</source-url></note-attributes>';
  const result = parseEnex(
    file(
      note('前' + media + hidden + media + '後', data) +
        note(media, '<title>画像のみ</title><resource><data encoding="base64"/></resource>') +
        note(hidden, '<title>暗号化のみ</title>') +
        note('', source),
    ),
  );
  assert.deepEqual(result, {
    notes: [
      { title: '', body: '前後', tags: [] },
      { title: '', body: '', tags: [], sourceUrl: 'http://example.org/page' },
    ],
    resources: 2,
    encrypted: 2,
    skipped: 2,
  });
});

test('表示テキスト、表の列、改行を保ち、スクリプトや危険なリンク先は取り込まない', () => {
  const result = parseEnex(
    file(
      note(
        `<script>throw Error()</script><style>body { color: red }</style>
    <iframe src="https://example.org/never">非表示</iframe><img src="https://example.org/no.png"/>
    <table><tr><th>見出し</th><th>列2</th></tr><tr><td>甲</td><td>乙</td></tr></table>
    <div title='1 > 0'><a href="javascript:alert(1)">文字</a> <a href='https://example.org'>https://example.org</a></div>
    <div>&amp;lt;文字&amp;gt;<!-- <en-crypt/> --><br/>&lt;script&gt;</div>`,
        '<note-attributes><source-url>https://id:pass@example.org</source-url></note-attributes>',
      ),
    ),
  );
  assert.deepEqual(result.notes, [
    {
      title: '',
      body: '見出し\t列2\n甲\t乙\n文字 https://example.org\n&lt;文字&gt;\n<script>',
      tags: [],
    },
  ]);
  assert.equal(result.encrypted, 0);
});

test('分割されたCDATA、本文に書かれたタグの例、コードの字下げを保つ', () => {
  const result = parseEnex(
    file(
      '<note><content><![CDATA[<en-note><!----><span>一</span>\r\n  <span>二</span>' +
        '<pre>abc\r\n  &lt;data&gt;\r\n]]]]><![CDATA[&gt;</pre>' +
        '<x:script xmlns:x="http://www.w3.org/1999/xhtml">非表示</x:script>' +
        '</en-note>]]></content><created>20231015T053000.123Z</created></note>',
    ),
  );
  assert.equal(result.notes[0].body, '一\n二\nabc\n  <data>\n]]>');
  assert.equal(result.notes[0].created, '2023-10-15T05:30:00.123Z');
});

test('ENEXとENMLの実体定義、外部のDTD、壊れたXMLや重複した本文を拒否する', () => {
  for (const xml of [
    '',
    '<html/>',
    '<en-export>途中',
    '<?xml invalid?>' + file(''),
    file('<note><note/></note>'),
    file('<note></en-export>'),
    file('文字'),
    file('') + file(''),
    '<!DOCTYPE en-export SYSTEM "https://example.org/file.dtd">' + file(''),
    '<!DOCTYPE en-export [<!ENTITY x SYSTEM "file:///tmp/secret">]>' + file(note('内容')),
    file(
      '<note><content><![CDATA[<!DOCTYPE en-note [<!ENTITY x "abc">]><en-note>&x;</en-note>]]></content></note>',
    ),
    file('<note><content><![CDATA[<div>別の形式</div>]]></content></note>'),
    file(note('<div>閉じ忘れ')),
    file(note('<div a="1" a="2"/>')),
    file(note('内容', '<content/>')),
    file(note('内容', '<title>&unknown;</title>')),
    file(note('&#x110000;')),
    file(note('&#0;')),
    file(note('<div>'.repeat(256) + '</div>'.repeat(256))),
  ])
    assert.throws(() => parseEnex(xml), SyntaxError);
});

test('取り込めないノートも5万件の上限に含める', () => {
  const many = '<note/>'.repeat(50_000);
  assert.equal(parseEnex(file(many)).skipped, 50_000);
  assert.throws(() => parseEnex(file(many + note('追加分'))), SyntaxError);
});
