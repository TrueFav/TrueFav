import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { markdownLinks } from '../src/lib/markdown-links';
import { renderMarkdown } from '../src/lib/markdown';
import {
  noteLinkInsertion,
  noteLinkTarget,
  noteMatches,
  replaceInNote,
} from '../src/lib/markdown-navigation';

test('メモ内の検索は本文のUTF-16位置を返し、記号は文字どおり・一致は重複なしで扱う', () => {
  assert.deepEqual(noteMatches('🧭 **\n**', '**'), [3, 6]);
  assert.deepEqual(noteMatches('aaaaa', 'aa'), [0, 2]);
  assert.deepEqual(noteMatches('Abc abc', 'abc'), [4]);
  assert.deepEqual(noteMatches('本文', ''), []);
});

test('一括置換は $ 記号や空文字をそのまま扱い、10万字を超える結果を生成しない', () => {
  assert.equal(replaceInNote('a+a+', 'a+', '$&', 4), '$&$&');
  assert.equal(replaceInNote('123123', '2', '', 4), '1313');
  assert.equal(replaceInNote('本文', '', '追加', 4), '本文');
  assert.equal(replaceInNote('a'.repeat(100000), 'a', 'b'.repeat(100000), 100000), undefined);
});

test('目次はプレビューと同じ見出しに限定し、コード・コメント・改行・絵文字の後も正しい位置に移動する', (t) => {
  const window = new Window();
  t.after(() => window.happyDOM.close());
  const source = [
    '---',
    'title: 例',
    '# front matter',
    '---',
    '# 序章 🧭',
    '~~~',
    '## コード',
    '~~~',
    '<!--',
    '# コメント',
    '-->',
    '> ## **次章**',
    '### 次章',
  ].join('\r\n');
  const headings: string[][] = [];
  renderMarkdown(source, {
    document: window.document as unknown as Document,
    onHeading(node, offset) {
      headings.push([node.tagName, node.textContent ?? '', source.slice(offset).split('\r\n')[0]]);
    },
  });
  assert.deepEqual(headings, [
    ['H1', '序章 🧭', '序章 🧭'],
    ['H2', '次章', '**次章**'],
    ['H3', '次章', '次章'],
  ]);
});

test('重複タイトルは解決可能なパス、次に別名を使う。一意に決まらない場合は候補から外す', () => {
  const notes = [
    { title: '喫茶店', notePath: '京都/喫茶店.md' },
    { title: '喫茶店', notePath: '大阪/喫茶店.md' },
    { title: '喫茶店', noteAliases: ['喫茶店#東京', '都内の店'] },
    { title: '喫茶店' },
    { title: 'この店' },
  ].map((note, i) => ({ ...note, id: String(i), url: 'https://notes.truefav.invalid/' + i }));
  const lookup = markdownLinks(notes);
  const resolve = (target: string) => lookup({ notePath: '京都/計画.md' }, target, 'wiki');
  assert.deepEqual(
    notes.map((note) => noteLinkTarget(note, resolve)),
    ['喫茶店', '/大阪/喫茶店.md', '都内の店', undefined, 'この店'],
  );
});

test('リンクは選択中の文言を表示名にする。画像・コードなどリンクにならない挿入や複数行の上書きを防ぐ', () => {
  assert.equal(noteLinkInsertion('拠点', 0, 2, '喫茶店', '喫茶店'), '[[喫茶店|拠点]]');
  assert.equal(noteLinkInsertion('', 0, 0, '/大阪/喫茶店.md', '喫茶店'), '[[/大阪/喫茶店.md|喫茶店]]');
  assert.equal(noteLinkInsertion('行く', 2, 2, '行き先', '行き先'), '[[行き先]]');
  assert.equal(noteLinkInsertion('!', 1, 1, '店', '店'), undefined);
  assert.equal(noteLinkInsertion('~~~\n\n~~~', 4, 4, '店', '店'), undefined);
  assert.equal(noteLinkInsertion('a\nb', 0, 3, '店', '店'), undefined);
  assert.equal(noteLinkInsertion('a|b', 0, 3, '店', '店'), undefined);
});
