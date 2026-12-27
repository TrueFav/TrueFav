import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { withGuideStyles } from '../scripts/guide-styles.ts';
import { styleIds } from '../src/lib/usage-styles';
import type { Language } from '../src/lib/i18n';
import test from 'node:test';
import { Window } from 'happy-dom';
import { extractGuide, searchGuide } from '../src/lib/guide-search';
import { matchesSetting, normalizeSetting } from '../src/lib/settings-terms';

// 画面ごとに別の訳や手入力の検索用本文を持たない。配布する5言語をそのまま検査する。
const examples = {
  ja: [
    'データが消えた',
    'スマホを買い替えた',
    'いいねが保存されない',
    '容量が足りない',
    '他の人に見られたくない',
    '同期',
    'チェックボックス',
  ],
  en: [
    'my data disappeared',
    'new phone',
    'likes not saving',
    'out of space',
    'keep private',
    'sync',
    'checkbox',
  ],
  ko: ['데이터가 사라짐', '기기 변경', '좋아요 저장 안 됨', '저장 공간 부족', '비공개', '동기화', '체크박스'],
  'zh-CN': ['数据不见了', '换手机', '点赞未保存', '空间不足', '不想让别人看到', '同步', '复选框'],
  'zh-TW': ['資料不見了', '換手機', '按讚未儲存', '空間不足', '不想讓別人看到', '同步', '核取方塊'],
};

for (const [language, queries] of Object.entries(examples)) {
  test('ガイドの本文と見出しを端末内で検索し、該当する節や段落を開く ' + language, async () => {
    const window = new Window({
      settings: {
        disableJavaScriptEvaluation: true,
        disableJavaScriptFileLoading: true,
        disableCSSFileLoading: true,
        disableIframePageLoading: true,
      },
    });
    try {
      const doc = window.document as unknown as Document;
      const path = 'web/guide/' + (language === 'ja' ? '' : language + '/') + 'index.html';
      doc.documentElement.innerHTML = withGuideStyles(await readFile(path, 'utf8'), language as Language);
      const entries = extractGuide(doc);
      assert.deepEqual(entries, extractGuide(doc));
      assert.equal(searchGuide(entries, 'TrueFav New Tab')[0].entry.anchor, 'new-tab');
      const home = doc.querySelector('#new-tab-home + p + ol.steps');
      assert.equal(home?.children.length, 3);
      assert.ok(doc.querySelector('a[href="#new-tab-home"]'));
      for (const anchor of ['new-tab-home', 'new-tab-suggestions', 'new-tab-visibility']) {
        assert.ok(
          entries.some((entry) => entry.anchor === anchor),
          anchor,
        );
      }
      for (const id of styleIds) {
        const story = entries.find((entry) => entry.anchor === 'use-cases-' + id);
        assert.equal(story?.body.split('\n').length, 3, id);
        assert.equal(searchGuide(entries, story!.title)[0].entry.anchor, story!.anchor);
      }
      assert.equal(new Set(entries.map((entry) => entry.section)).size, 14);
      const nodes = [...doc.querySelectorAll('[id]')];
      assert.equal(new Set(nodes.map((node) => node.id)).size, nodes.length);
      for (const entry of entries) {
        assert.ok(doc.getElementById(entry.anchor), entry.anchor);
        assert.doesNotMatch(entry.body, /^▶/m);
        for (const [i, line] of entry.body.split('\n').entries()) {
          const target = entry.targets?.[i] ?? entry.anchor + '-p' + (i + 1);
          assert.equal(doc.getElementById(target)?.textContent?.replace(/\s+/g, ' ').trim(), line);
        }
      }
      for (const section of doc.querySelectorAll('.chapters > section')) {
        const title = section.querySelector('h2')!.textContent!;
        assert.equal(searchGuide(entries, title)[0].entry.section, section.id);
      }
      const expected = [
        'use-once',
        'local-care',
        'capture-check',
        'storage-size',
        'profiles',
        'sync',
        'checklist',
      ];
      const offline = JSON.parse(JSON.stringify(entries));
      for (const [i, query] of queries.entries()) {
        const hits = searchGuide(entries, query);
        assert.deepEqual(searchGuide(offline, query), hits);
        const { entry, line, target, snippet } = hits[0];
        assert.ok(entry.anchor === expected[i] || target === expected[i], query);
        assert.ok(doc.getElementById(target));
        assert.ok(snippet && entry.body.split('\n')[line]);
        if (target === 'checklist') assert.match(snippet, /- \[ \]/);
      }
      assert.deepEqual(
        searchGuide(entries, queries[5], 3).map((hit) => hit.entry.anchor),
        ['sync', 'sync-backup', 'sync-check'],
      );
      assert.equal(searchGuide(entries, 'ＣｈａｔＧＰＴ')[0].entry.anchor, 'chatgpt');
      assert.equal(searchGuide(entries, 'MCP')[0].entry.anchor, 'cloud-mcp');
      assert.equal(searchGuide(entries, '   ').length, 0);
      assert.equal(searchGuide(entries, 'ChatGPT NONEXISTENTTESTQUERY').length, 0);
    } finally {
      await window.happyDOM.close();
    }
  });
}

test('普段の言葉を設定の項目にも対応させる', () => {
  for (const [q, label] of [
    ['データが消えた', '保存先と同期'],
    ['スマホを買い替えた', '機種変更・別の端末への引き継ぎ'],
    ['いいねが保存されない', 'SNS連携'],
    ['容量が足りない', '保存容量の内訳'],
    ['他の人に見られたくない', 'プロファイル'],
    ['New phone', 'Move to another device'],
    ['좋아요 저장 안 됨', '소셜 연동'],
    ['空间不足', '存储空间使用明细'],
    ['不想讓別人看到', '設定檔'],
  ])
    assert.ok(matchesSetting(normalizeSetting(q).split(' '), label), q);
  assert.ok(!matchesSetting(['いいねが保存されない'], 'スマホから保存'));
});

test('検索語が離れている場合は同じ段落の一致を優先し、短い語や記号で誤検出しない', () => {
  const body = '画像はpixiv\n' + '☀🌸'.repeat(100) + '最後の画像とメモ';
  const entries = [{ title: '使い方', body, anchor: 'test', section: 'test' }];
  const [hit] = searchGuide(entries, 'メモ　画像');
  assert.equal(hit.target, 'test-p2');
  assert.match(hit.snippet, /最後の画像とメモ/);
  assert.doesNotMatch(hit.snippet, /[\ud800-\udfff]/u);
  for (const query of ['X', '.*', '[a-z]', '<img>']) assert.deepEqual(searchGuide(entries, query), []);
});
