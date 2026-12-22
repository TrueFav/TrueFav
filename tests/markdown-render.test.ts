import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { runInNewContext } from 'node:vm';
import { Window } from 'happy-dom';
import { markdownDetails, markdownReferences, markdownScript, renderMarkdown } from '../src/lib/markdown';

function setup(t: TestContext) {
  const window = new Window();
  t.after(() => window.happyDOM.close());
  return { document: window.document as unknown as Document };
}

test('見出し・入れ子の一覧・番号・引用・強調を表示し、通常の本文の改行を残す', (t) => {
  const view = renderMarkdown(
    [
      '# 見出し',
      '## 副題 ##',
      '上段',
      '下段 **太字と*斜体***の例',
      '',
      '> **引用**と _斜体_、~~訂正~~、==注目==',
      '> 二行目',
      '- 親',
      '  * 子',
      '+ 次',
      '3. 三',
      '4. 四',
      '---',
      '\\*記号\\* と test_key_name',
    ].join('\n'),
    setup(t),
  );
  assert.equal(view.className, 'markdown-body');
  assert.equal(view.querySelector('h1')?.textContent, '見出し');
  assert.equal(view.querySelector('h2')?.textContent, '副題');
  assert.match(view.querySelector('p')!.textContent, /^上段\n下段/);
  assert.equal(view.querySelector('p strong em')?.textContent, '斜体');
  assert.equal(view.querySelector('blockquote strong')?.textContent, '引用');
  assert.equal(view.querySelector('blockquote em')?.textContent, '斜体');
  assert.equal(view.querySelector('blockquote del')?.textContent, '訂正');
  assert.equal(view.querySelector('blockquote .markdown-highlight')?.textContent, '注目');
  assert.equal(view.querySelector('ul ul li')?.textContent, '子');
  assert.equal(view.querySelector('ol')?.start, 3);
  assert.equal(view.querySelectorAll('ol li').length, 2);
  assert.equal(view.querySelector('hr + p')?.textContent, '*記号* と test_key_name');
});

test('チェックは通常は読み取り専用。プレビューでは CRLF・絵文字・引用・番号を含む本文の正確な位置を返す', (t) => {
  const options = setup(t);
  const source = '🧭\r\n- [ ] 準備\r\n  - [X] 出発\n> 10) [x] 帰宅';
  const read = renderMarkdown(source, options);
  assert.deepEqual(
    [...read.querySelectorAll('input')].map((box) => [box.disabled, box.checked]),
    [
      [true, false],
      [true, true],
      [true, true],
    ],
  );
  const changed: [number, boolean][] = [];
  const preview = renderMarkdown(source, {
    ...options,
    onCheck: (offset, checked) => changed.push([offset, checked]),
  });
  options.document.body.append(preview);
  for (const box of preview.querySelectorAll('input')) box.click();
  assert.deepEqual(changed, [
    [source.indexOf('[ ]') + 1, true],
    [source.indexOf('[X]') + 1, false],
    [source.indexOf('[x]') + 1, false],
  ]);
});

test('表の左右・中央寄せ、セルの記号、コード・別名内の縦線を区別する', (t) => {
  const source = [
    '|資料|説明|個数|',
    '|:---|:---:|---:|',
    '|[[前のノート|参照]]|`a|b`|42|',
    '|**メモ**|A\\|B|![](図.png)|',
    '[[次のノート|続き]]',
  ].join('\n');
  const view = renderMarkdown(source, { ...setup(t), resolveLink: () => () => {} });
  assert.equal(view.querySelectorAll('thead th').length, 3);
  assert.equal(view.querySelectorAll('tbody td').length, 6);
  assert.equal(view.querySelector('td button')?.textContent, '参照');
  assert.equal(view.querySelector('.markdown-center code')?.textContent, 'a|b');
  assert.equal(view.querySelector('td.markdown-right')?.textContent, '42');
  assert.equal(view.querySelector('tbody tr:last-child td:nth-child(2)')?.textContent, 'A|B');
  assert.equal(view.querySelector('td strong')?.textContent, 'メモ');
  assert.equal(view.querySelector('.markdown-table + p button')?.textContent, '続き');
  assert.deepEqual(
    markdownReferences(source).map((ref) => source.slice(ref.start, ref.end)),
    ['前のノート', '図.png', '次のノート'],
  );
});

test('プロパティ・コメント・コード例の画像とタグを取り込まず、参照の元位置は改行や前後の空白に依存しない', (t) => {
  const source = [
    '---',
    'tags: [#プロパティ]',
    'cover: ![[使わない.jpg]]',
    '---',
    '本文 #旅行/京都 #旅行/京都 #2026 #a-b #ぼん #한글 #1_2',
    '%% #秘匿',
    '![[隠す.jpg]] %% #公開',
    '<!-- #コメント ![図](ignore.jpg) -->',
    '`#例 ![[素通り.png]]`',
    '\\![](escaped.png) \\#無視',
    '```html',
    '<b>手本</b> #見本',
    '![画像](sample.jpg)',
    '```',
    '',
    '    ![[見本.png]] #字下げ',
    '',
    ' > - [ ] [[ 先#位置 |別名]] [次](旅%20日記.md "題")',
    '🎨 ![[絵 葉書.png|120]] ![説明]( <画像/青 空.png> "青" )',
    '![外部](https://example.test/private.png) ![[//example.test/external.png]]',
    '~~~',
    '#閉じ忘れ ![[非表示.png]]',
  ].join('\r\n');
  const { references, tags } = markdownDetails(source);
  assert.deepEqual([...tags], ['旅行/京都', 'a-b', 'ぼん', '한글', '1_2', '公開']);
  assert.deepEqual(
    references.map((ref) => [ref.kind, ref.image, ref.target]),
    [
      ['wiki', false, '先#位置'],
      ['markdown', false, '旅%20日記.md'],
      ['wiki', true, '絵 葉書.png'],
      ['markdown', true, '画像/青 空.png'],
    ],
  );
  for (const { start, end, target } of references) assert.equal(source.slice(start, end), target);
  const view = renderMarkdown(source, setup(t));
  assert.doesNotMatch(view.textContent, /プロパティ|秘匿|コメント/);
  assert.equal(view.querySelector('pre code')?.textContent, '<b>手本</b> #見本\n![画像](sample.jpg)');
  assert.equal(view.querySelectorAll('pre code').length, 3);
  assert.equal(view.querySelectorAll('b').length, 0);
  assert.equal(view.querySelectorAll('[data-markdown-image]').length, 2);
});

test('HTMLは文字として表示し、許可した HTTP(S) 以外のリンクや外部画像の取得先を作らない', (t) => {
  const source = [
    '<script>alert(1)</script><img src="https://example.test/pixel" onerror="alert(2)">',
    '<svg onload=alert(3)><iframe srcdoc="埋め込み"></iframe>',
    '[危険](javascript:alert(1)) [data](data:text/html,bad) [端末](file:///private)',
    '[資格情報](https://name:secret@example.invalid/) [内部](https://notes.truefav.invalid./x)',
    '[壊れたURL](https://%) [別のホスト](//example.test/)',
    '![外部](https://example.test/track?id=secret) ![[https://example.test/track]]',
    '![SVG](data:image/svg+xml;base64,QQ==) ![画像](blob:untrusted)',
    '[案内](https://example.test/a_(b)?x=1 "説明") <http://example.test/> https://example.test/記事。',
  ].join('\n');
  const view = renderMarkdown(source, {
    ...setup(t),
    resolveLink: () => assert.fail('内部リンク以外は解決しない'),
    resolveImage: () => assert.fail('外部画像は解決しない'),
  });
  assert.match(view.textContent, /<script>alert\(1\)<\/script>/);
  assert.equal(
    view.querySelector('script, img, svg, iframe, [src], [onerror], [onload], [data-markdown-image]'),
    null,
  );
  assert.doesNotMatch(view.textContent, /track\?id=secret/);
  const links = [...view.querySelectorAll('a')];
  assert.deepEqual(
    links.map((el) => el.href),
    ['https://example.test/a_(b)?x=1', 'http://example.test/', 'https://example.test/%E8%A8%98%E4%BA%8B'],
  );
  for (const anchor of links) {
    assert.equal(anchor.target, '_blank');
    assert.equal(anchor.rel, 'noopener noreferrer');
  }
  assert.deepEqual(markdownReferences(source), []);
});

test('内部リンクは選択時に開き、未解決のリンクはそのまま。画像は保存済みデータだけを埋め込む', (t) => {
  const opened: string[] = [];
  const source =
    '[[別のメモ|表示]] [次](次%20の.md) [[未登録]] [外部](https://example.test/)\n![[旅/写真.png|120]] ![表示名](図.png) ![](未登録.png)';
  const view = renderMarkdown(source, {
    ...setup(t),
    resolveLink(target, kind) {
      if (target !== '未登録') return () => opened.push(kind + target);
    },
    openExternal(url) {
      opened.push(url);
    },
    resolveImage(target, kind, start, end) {
      assert.equal(source.slice(start, end), target);
      if (kind === 'wiki') return 'data:image/webp;base64,QQ==';
      if (target === '図.png') return 'https://example.test/tracker';
    },
  });
  assert.deepEqual(opened, []);
  assert.match(view.textContent, /\[\[未登録\]\]/);
  assert.equal(view.querySelector('a'), null);
  const buttons = [...view.querySelectorAll('button')];
  assert.deepEqual(
    buttons.map((btn) => btn.textContent),
    ['表示', '次', '外部'],
  );
  for (const btn of buttons) {
    assert.equal(btn.type, 'button');
    btn.click();
  }
  assert.deepEqual(opened, ['wiki別のメモ', 'markdown次%20の.md', 'https://example.test/']);
  assert.equal(view.querySelectorAll('img').length, 1);
  assert.equal(view.querySelector('img')?.alt, '写真.png');
  assert.equal(view.querySelector('img')?.width, 120);
  assert.equal(view.querySelector('[data-markdown-image="図.png"]')?.textContent, '表示名');
  assert.equal(view.querySelector('[data-markdown-image="未登録.png"]')?.textContent, '未登録.png');
});

test('画像の読み込みを保留しても Wiki の幅と高さを引き継ぐ', (t) => {
  const view = renderMarkdown('![[写真.png|120x80]] ![[図.png|70]] ![[記録.png|説明]]', setup(t));
  const sizes = [...view.querySelectorAll<HTMLElement>('[data-markdown-image]')].map(({ dataset }) => [
    dataset.width,
    dataset.height,
  ]);
  assert.deepEqual(sizes, [
    ['120', '80'],
    ['70', undefined],
    [undefined, undefined],
  ]);
});

test('オフライン用スクリプトはアプリの外部変数なしで同じ DOM を生成する', (t) => {
  const { document } = setup(t);
  const source = '# 手帳\n- [x] 予定\n**重要** [案内](https://example.test) ![[図.png]]';
  assert.doesNotMatch(markdownScript, /<\/script/i);
  const render: typeof renderMarkdown = runInNewContext(markdownScript + '\nrenderMarkdown', {
    document,
    URL,
  });
  assert.equal(render(source).outerHTML, renderMarkdown(source, { document }).outerHTML);
});

test('10万字に近い未閉じ記号、長い空白、一覧、表でも要素を増やしすぎず末尾まで表示する', (t) => {
  const options = setup(t);
  for (const input of [
    '['.repeat(99_990),
    '# 先頭' + ' '.repeat(99_980),
    '[長文](a' + ' '.repeat(99_960) + 'b)',
    '- [ ] 予定\n'.repeat(10_000),
    '|a|\n|---|\n' + '|'.repeat(99_970) + '\n',
    '![[a]]'.repeat(15_000),
  ]) {
    const view = renderMarkdown(input + '末尾', options);
    assert.ok(view.textContent.endsWith('末尾'));
    assert.ok(view.querySelectorAll('*').length < 5100);
    assert.ok(view.querySelectorAll('[data-markdown-image]').length <= 64);
  }
});
