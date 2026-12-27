import assert from 'node:assert/strict';
import test from 'node:test';
import { linkClick, publicPage, siteOrigin, sourceGroup, styleView } from '../src/guide/analytics-events';
import { styleIds } from '../src/lib/usage-styles';

test('解析対象は公式紹介・ガイド10ページに限定し、検索語やフラグメントを除く', () => {
  for (const section of ['about', 'guide']) {
    for (const lang of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW']) {
      const path = '/' + section + '/' + (lang === 'ja' ? '' : lang + '/');
      const page = publicPage(new URL(path + 'index.html?q=private#private', siteOrigin));
      assert.equal(page?.page_location, siteOrigin + path);
      assert.equal(page?.language, lang);
      assert.ok(!JSON.stringify(page).includes('private'));
    }
  }
  for (const path of [
    '/',
    '/index.html?demo=1',
    '/migrate/',
    '/videos/',
    '/about/android/',
    '/privacy.html',
    '/guide/ja/',
    'https://example.com/guide/',
    'http://truefav.github.io/about/',
  ])
    assert.equal(publicPage(new URL(path, siteOrigin)), undefined);
});

test('流入元・リンク・スタイルを固定値に変換し、その他の文字列を計測に渡さない', () => {
  assert.equal(sourceGroup('https://x.com/private?query=private'), 'x');
  assert.equal(sourceGroup('https://x.com.example/private'), 'other');
  assert.equal(sourceGroup('private'), 'other');
  assert.equal(sourceGroup(''), 'direct');
  for (const style of styleIds)
    assert.deepEqual(styleView('#use-cases-' + style), { name: 'style_view', style });
  assert.equal(styleView('#use-cases-reading-private'), undefined);
  assert.deepEqual(linkClick(new URL('/index.html?demo=1&text=private', siteOrigin)), { name: 'demo_click' });
  assert.deepEqual(linkClick(new URL('https://play.google.com/apps/testing/io.github.truefav.mobile')), {
    name: 'android_store_click',
  });
  assert.deepEqual(linkClick(new URL('https://chromewebstore.google.com/detail/truefav/abc')), {
    name: 'chrome_store_click',
  });
  assert.equal(linkClick(new URL('https://github.com/sponsors/TrueFav')), undefined);
  assert.equal(linkClick(new URL('https://example.com/index.html?demo=1')), undefined);
});
