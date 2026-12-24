import assert from 'node:assert/strict';
import test from 'node:test';
import { matchesSetting, normalizeSetting } from '../src/lib/settings-terms';
import { linkIssue, classify } from '../src/lib/link-check';
import { matchedExcerpt } from '../src/lib/search-context';
import { orderLibraryRows } from '../src/lib/query';
import { searchReasons } from '../src/lib/search-reasons';
import type { Bookmark } from '../src/lib/types';

const item: Bookmark = {
  kind: 'bookmark',
  id: 'one',
  title: '窓辺のＣａｆｅ',
  text: '焼き菓子専門店',
  memo: '土曜日の朝',
  tags: ['外出', '休日'],
  url: 'https://example.org/store',
  savedAt: '2026-12-20T00:00:00Z',
  updatedAt: '2026-12-20T00:00:00Z',
};
test('検索結果に一致した項目だけを示し、除外語と内部URLを含めない', () => {
  assert.deepEqual(searchReasons(item, 'cafe 朝 -店'), ['title', 'memo']);
  assert.deepEqual(searchReasons(item, '店 外出', { article: true, includeTags: true }), [
    'text',
    'article',
    'tags',
  ]);
  assert.deepEqual(searchReasons(item, '店 外出'), ['text']);
  assert.deepEqual(searchReasons(item, 'store'), ['address']);
  assert.deepEqual(searchReasons(item, '-店'), []);
  const note = { ...item, url: 'https://notes.truefav.invalid/12345678-1234-4123-8123-000000000001' };
  assert.deepEqual(searchReasons(note, 'truefav'), []);
});

test('離れた検索語でも最初の抜粋に両方の前後が見える', () => {
  const source = '花'.repeat(310) + 'の朝です。' + '🌳'.repeat(350) + '夕焼けの空' + '🌸'.repeat(200);
  const excerpt = matchedExcerpt(source, '朝 夕焼け -雪');
  assert(excerpt && excerpt.includes('の朝です') && excerpt.includes('夕焼けの空'));
  assert(Array.from(excerpt).length < 150 && !/[\ud800-\udfff]/u.test(excerpt));
});

test('機種変更・認証・画像など実際に選べる設定だけを別名で探せる', () => {
  for (const [query, label] of [
    ['引っ越し', '機種変更前の確認'],
    ['書きかけ', '下書き一覧'],
    ['顔認証', '端末認証'],
    ['ＦＡＶＩＣＯＮ', 'サイトのアイコン'],
    ['機種変更', 'New device'],
    ['草稿', '下書き'],
    ['동기화', 'Cloud sync'],
    ['离线', '離線'],
    ['控え', 'Offline copies'],
  ])
    assert(matchesSetting([normalizeSetting(query)], label), label);
  assert(!matchesSetting(['顔認証'], '画像の保存'));
  assert(!matchesSetting(['同期'], '下書き一覧', '同期とバックアップ'));
  assert(matchesSetting(['同期', '書きかけ'], '下書き一覧', '同期とバックアップ'));
});

test('確認不能は再試行の目安を分け、リンク切れ候補は404・410に限定する', () => {
  for (const [code, reason] of [
    [401, 'restricted'],
    [403, 'restricted'],
    [429, 'limited'],
    [408, 'temporary'],
    [503, 'temporary'],
    [0, 'unreadable'],
    [405, 'unsupported'],
  ] as const) {
    assert.equal(classify(code), 'unknown');
    assert.equal(linkIssue(code), reason);
  }
  assert.equal(linkIssue(404), 'notFound');
  assert.equal(linkIssue(410), 'gone');
  assert.equal(linkIssue(200), undefined);
});
test('ピン順は絞り込みと欠けたカードをまたいでも保たれる', () => {
  const second = { ...item, id: 'two' };
  const third = { ...item, id: 'three' };
  const pins = new Set(['other', third.id, item.id]);
  assert.deepEqual(orderLibraryRows([item, second, third], pins), [third, item, second]);
  assert.deepEqual(orderLibraryRows([second], pins, true), []);
  assert.deepEqual(orderLibraryRows([second], pins), [second]);
  assert.deepEqual(orderLibraryRows([], pins, true), []);
});
