import assert from 'node:assert/strict';
import test from 'node:test';
import { editions } from '../scripts/style-stories';
import { languages, type Language } from '../src/lib/i18n';
import { goals } from '../src/lib/onboarding';
import { styleIds, styleTitle, isStyleId, recommendedStyles, stylesPath } from '../src/lib/usage-styles';

test('選択した目的ごとの代表例を先に置き、関連する使い方を重複させない', () => {
  const recommendations = recommendedStyles(['notes', 'links', 'ai']);
  assert.deepEqual(recommendations.slice(0, 3), ['journal', 'bookmarks', 'ai']);
  assert.equal(recommendations.length, new Set(recommendations).size);
  assert.deepEqual(recommendedStyles([]), []);
  assert.deepEqual(new Set(recommendedStyles(goals)), new Set(styleIds));
  for (const key of [null, '__proto__', 'toString', 'journal#ai', '../../', '', 123])
    assert.equal(isStyleId(key), false);
});

test('5言語の活用例はどれもスマホからPCへ、さらに外出先までの手順と個別URLを持つ', () => {
  for (const lang of Object.keys(languages) as Language[]) {
    const book = editions[lang];
    const overview = lang === 'ja' ? '/guide/#use-cases' : `/guide/${lang}/#use-cases`;
    assert.equal(stylesPath(lang), overview);
    assert.match(book.sync, /Google Drive.+Dropbox/);
    assert.equal(new Set(styleIds.map((id) => styleTitle(id, lang))).size, 7);
    assert.deepEqual(Object.keys(book.stories), [...styleIds]);
    for (const id of styleIds) {
      const { title, phone, desktop, later } = book.stories[id];
      assert.ok([title, phone, desktop, later].every((value) => value.trim().length > 0));
      assert.equal(stylesPath(lang, id), overview + '-' + id);
      assert.equal(isStyleId(id), true);
    }
  }
});
