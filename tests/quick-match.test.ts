import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Bookmark } from '../src/lib/types';
import { sidePanelCandidates } from '../src/lib/side-panel';
import { oneEdit, quickMatcher } from '../src/lib/quick-match';

function link(id: string, title: string, tags: string[] = []): Bookmark {
  const date = '2026-01-01T00:00:00.000Z';
  return {
    kind: 'bookmark',
    id,
    title,
    tags,
    text: '',
    url: 'https://example.org/' + id,
    savedAt: date,
    updatedAt: date,
  };
}
test('通常の一致を先にし、かな・漢字の読み・濁点・アクセントを候補に補う', () => {
  const links = [
    link('r', '東京の図書館'),
    link('h', 'とうきょうの本屋'),
    link('k', 'トウキョウマップ'),
    link('c', 'Café ガイド'),
    link('t', '記録', ['ごとう']),
  ];
  const matches = (query: string, limit = 6) =>
    sidePanelCandidates(
      links,
      { mode: 'all' },
      { query, limit, links: ['r'], ranking: ['k'], suggestSimilar: true },
    ).items.map((item) => item.id);
  assert.deepEqual(matches('とうきょう'), ['h', 'r', 'k']);
  assert.deepEqual(matches('ﾄｳｷｮｳ', 1), ['k']);
  assert.deepEqual(matches('トウキョウ としょかん'), ['r']);
  assert.deepEqual(matches('cafe ｶﾞｲﾄﾞ'), ['c']);
  assert.deepEqual(matches('ゴトウ'), ['t']);
  assert.deepEqual(matches('"とうきょう"'), ['h']);
  assert.deepEqual(matches('とうきょう -本屋'), []);
  assert.deepEqual(sidePanelCandidates(links, { mode: 'all' }, { query: 'とうきょう' }).items, [links[1]]);
});
test('候補の補完にはタイトルとマイタグだけを使い、URLやSNS・削除済みの絞り込みを守る', () => {
  const hidden = { ...link('gone', '京都'), trashedAt: '2026-01-04T00:00:00Z' };
  const memo = { ...link('memo', '情報'), memo: '京都' };
  const links = [link('a', '京都', ['旅']), hidden, memo, link('b', '京都', ['写真'])];
  const options = { query: 'きょうと', suggestSimilar: true };
  assert.deepEqual(sidePanelCandidates(links, { mode: 'bookmarks', tag: '旅' }, options).items, [links[0]]);
  assert.equal(sidePanelCandidates(links, { mode: 'all' }, options).total, 2);
  assert.equal(sidePanelCandidates(links, { mode: 'social' }, options).total, 0);
  for (const raw of [
    'visit.example',
    'https://sample.com',
    'a@b',
    '-test',
    '"test"',
    'a'.repeat(65),
    'a',
    'a b c d e',
  ])
    assert.equal(quickMatcher(raw), undefined);
});
test('1文字の入力ミスは読みの一致より後に補う。短い語・数値・複数ミスは広げない', () => {
  for (const term of ['javscript', 'javascriptx', 'javascropt', 'javascrpit'])
    assert.equal(oneEdit(term, 'javascript'), true);
  assert.equal(oneEdit('scripts', 'picturs'), false);
  const pages = [
    link('t', 'Javascript Guide'),
    link('exact', 'Javascrpit Guide'),
    link('jp', 'プログラミング'),
  ];
  const matches = (query: string) =>
    sidePanelCandidates(pages, { mode: 'all' }, { query, suggestSimilar: true, links: ['t'] }).items.map(
      (p) => p.id,
    );
  assert.deepEqual(matches('javascrpit'), ['exact', 't']);
  assert.deepEqual(matches('プログラミグ'), ['jp']);
  assert.deepEqual(matches('javascrpit guied'), ['exact']);
  assert.deepEqual(matches('jv'), []);
  assert.equal(quickMatcher('2026')!(link('n', '2025')), 0);
});
