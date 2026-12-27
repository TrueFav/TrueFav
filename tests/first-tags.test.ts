import assert from 'node:assert/strict';
import test from 'node:test';
import { firstTagExamples } from '../src/lib/first-tags';
import { currentLanguage, setLanguage } from '../src/lib/i18n';

test('マイタグの例は空の保存先でだけ表示し、入力中や候補の取得前には出ない', () => {
  const site = (tag: string) => tag === 'example.com';
  const selected = ['example.com'];
  assert.equal(firstTagExamples(undefined, selected, '', site), undefined);
  assert.equal(firstTagExamples(['自分のタグ'], selected, '', site), undefined);
  for (const input of ['東', '旅行、', ' ', 'a'])
    assert.equal(firstTagExamples([], selected, input, site), undefined);
  assert.equal(firstTagExamples([], [...selected, '手入力'], '', site), undefined);
  const before = currentLanguage();
  try {
    for (const [language, first] of Object.entries({
      ja: '行きたい',
      en: 'Places to go',
      ko: '가고 싶은 곳',
      'zh-CN': '想去',
      'zh-TW': '想去',
    })) {
      setLanguage(language);
      const options = firstTagExamples([], selected, '', site);
      assert.equal(options?.tags.length, 4);
      assert.equal(options?.tags[0], first);
      assert.equal(firstTagExamples([], [first], '', site), undefined);
      assert.deepEqual(selected, ['example.com']);
    }
  } finally {
    setLanguage(before);
  }
});
