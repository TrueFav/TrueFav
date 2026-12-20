import assert from 'node:assert/strict';
import test from 'node:test';
import { parseBookmarksHtml } from '../src/lib/bookmarks-import';

const header = '<!DOCTYPE NETSCAPE-Bookmark-file-1>';
const list = (body: string) => header + '<DL><p>' + body + '</DL><p>';

test('Chrome・Edge形式のフォルダ階層と保存日時を読み、同じURLの項目も元の順に渡す', () => {
  const result = parseBookmarksHtml(`\uFEFF${header}
    <!-- This is an automatically generated file.
         <DT><A HREF="https://ignored.example/">無視</A> -->
    <META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
    <TITLE>Bookmarks</TITLE>
    <H1>Bookmarks</H1>
    <DL><p>
      <DT><H3 PERSONAL_TOOLBAR_FOLDER="true">バー</H3>
      <DL><p>
        <DT><H3 ADD_DATE="900">A &amp; B</H3>
        <DL><p>
          <DT><A HREF="https://example.org/?p=1&amp;q=2#part" ADD_DATE="1704067200"
            ICON="data:image/png;base64,AA=="> 本 &quot;読書&quot; &#x1F4D6; </A>
        </DL><p>
        <DT><A HREF="https://example.org/?p=1&amp;q=2#part">同じURL</A>
      </DL><p>
      <DT><A HREF="http://example.org">最上位</A>
    </DL><p>`);

  assert.deepEqual(result, {
    bookmarks: [
      {
        url: 'https://example.org/?p=1&q=2#part',
        title: '本 "読書" 📖',
        savedAt: '2024-01-01T00:00:00.000Z',
        folders: ['バー', 'A & B'],
        tags: [],
      },
      { url: 'https://example.org/?p=1&q=2#part', title: '同じURL', folders: ['バー'], tags: [] },
      { url: 'http://example.org', title: '最上位', folders: [], tags: [] },
    ],
    skipped: 0,
  });
});

test('FirefoxのタグとDDの説明を読み、フォルダの説明や他の項目が混ざらない', () => {
  const { bookmarks, skipped } = parseBookmarksHtml(
    list(`
    <dt><h3>仕事</h3><dd>フォルダの説明
    <dl>
      <dt><a tags=' R&amp;D, ,blog post,写真 ' add_date='123' href = 'https://example.org/a'>A&#39;s</a></dt>
      <dd>一行目<br>説明の<a href="https://ignored.example/">リンク</a> &amp;lt;
      <dt><a href="javascript:void(0)">無効</a>
      <dd>対象外の説明
      <hr>
      <dt><a href=https://example.org/b ADD_DATE="invalid" LAST_MODIFIED="1234">B</a>
    </dl>`),
  );

  assert.equal(skipped, 1);
  assert.deepEqual(bookmarks, [
    {
      url: 'https://example.org/a',
      title: "A's",
      tags: ['R&D', 'blog post', '写真'],
      folders: ['仕事'],
      savedAt: '1970-01-01T00:02:03.000Z',
      description: '一行目\n説明のリンク &lt;',
    },
    { url: 'https://example.org/b', title: 'B', tags: [], folders: ['仕事'] },
  ]);
});

test('Safari形式で最上位にDLがなくてもフォルダの内外を区別する', () => {
  const result = parseBookmarksHtml(`${header.toLowerCase()}
    <HTML><Title>Bookmarks</Title><H1>Bookmarks</H1>
    <DT><H3>Favorites</H3><DL><p>
      <DT><A HREF="https://example.org/a">A</A>
    </DL><p>
    <DT><A HREF="https://example.org/b">B</A><DD>詳細</DD>
    </HTML>`);
  assert.deepEqual(
    result.bookmarks.map((b) => b.folders),
    [['Favorites'], []],
  );
  assert.equal(result.bookmarks[1].description, '詳細');
});

test('画像やスクリプトを読み込まず、属性やスクリプト内のリンクを取り込まない', () => {
  const result = parseBookmarksHtml(
    list(`
    <script src="https://ignored.example/">
      throw new Error('<DT><A href="https://ignored.example/">無視</A>');
    </script>
    <iframe src="//ignored.example/"><DT><A href="https://ignored.example/">無視</A></iframe>
    <DT><A data-test='a > b HREF="https://ignored.example/"' href="https://example.org/"
      onclick="throw new Error()">本文<img src="https://ignored.example/"> &lt;b&gt;</A>`),
  );
  assert.deepEqual(result, {
    bookmarks: [{ url: 'https://example.org/', title: '本文 <b>', tags: [], folders: [] }],
    skipped: 0,
  });
});

test('HTTP(S)以外、相対リンク、認証情報付きURL、無効なURL、空の項目は除外数に含める', () => {
  const urls = [
    'chrome://settings/',
    'file:///path',
    'javascript:alert(1)',
    'data:text/html,foo',
    'about:blank',
    'ftp://example.org/',
    'https://user:pass@example.org/',
    '/path',
    'https://',
    '',
  ];
  const body = urls.map((url) => '<DT><A HREF="' + url + '">除外</A>').join('');
  assert.deepEqual(parseBookmarksHtml(list(body + '<DT><A>リンクなし</A>')), {
    bookmarks: [],
    skipped: urls.length + 1,
  });
});

test('通常のHTML、閲覧用HTML、途中で切れた書き出しは受け付けない', () => {
  const link = '<DT><A HREF="https://example.org/">項目</A>';
  for (const text of [
    '',
    '<DL>' + link + '</DL>',
    '<!doctype html><title>TrueFav · Offline library</title>' + list(link),
    header,
    header + '<DL>' + link,
    header + '</DL>',
    list(link + '<DT>'),
    list('<A HREF="https://example.org/">DTなし</A>'),
    list('<DT><A HREF="https://example.org/">途中<A HREF="https://example.org/">次の項目</A>'),
    list('<DT><A HREF="https://example.org/">途中'),
    list('<DT><H3>途中'),
    list('<DT><A HREF="途中>項目</A>'),
    list('<!-- 未完了'),
  ])
    assert.throws(() => parseBookmarksHtml(text), SyntaxError);
});

test('除外するURLも含めて5万件まで読み込む', () => {
  const skipped = '<DT><A HREF="about:blank">除外</A>'.repeat(49_999);
  const link = '<DT><A HREF="https://example.org/">項目</A>';
  const result = parseBookmarksHtml(list(skipped + link));
  assert.equal(result.bookmarks.length, 1);
  assert.equal(result.skipped, 49_999);
  assert.throws(() => parseBookmarksHtml(list(skipped + link + link)), SyntaxError);
});
