import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareArticle, searchArticles } from '../src/lib/article-search';
import { currentLanguage, setLanguage, type Language } from '../src/lib/i18n';
import { filterPosts } from '../src/lib/query';
import { socialName } from '../src/lib/social';
import { demoArticles, demoPosts, demoSearchExamples } from '../src/ui/demo';

const samples = {
  ja: {
    title: '駅から歩ける、朝の喫茶店5軒',
    tag: '珈琲',
    article: 'ネルドリップ',
    searches: ['自家焙煎', '表紙', '海辺', '余白 -本棚', '水彩画', '作業用BGM'],
  },
  en: {
    title: 'Five cafés for breakfast near the station',
    tag: 'Coffee',
    article: 'cloth filter',
    searches: ['coffee', 'sunset', 'watercolor', 'reading -coffee'],
  },
  ko: {
    title: '역에서 걸어갈 수 있는 아침 카페 5곳',
    tag: '커피',
    article: '융 필터',
    searches: ['커피', '노을', '수채화', '독서 -커피'],
  },
  'zh-CN': {
    title: '车站附近适合吃早餐的 5 家咖啡馆',
    tag: '咖啡',
    article: '绒布滤网',
    searches: ['咖啡', '晚霞', '水彩画', '阅读 -咖啡'],
  },
  'zh-TW': {
    title: '從車站走得到的 5 間早餐咖啡館',
    tag: '咖啡',
    article: '絨布濾網',
    searches: ['咖啡', '晚霞', '水彩畫', '閱讀 -咖啡'],
  },
} satisfies Record<Language, { title: string; tag: string; article: string; searches: string[] }>;

function identities(items: ReturnType<typeof demoPosts>) {
  return items.map((item) => [
    item.id,
    item.kind,
    item.url,
    item.savedAt,
    item.postedAt,
    ...(item.kind === 'post'
      ? [item.author.handle, item.links, item.media]
      : [item.social?.network, item.attachments]),
  ]);
}

for (const [locale, { title, tag, article, searches }] of Object.entries(samples)) {
  test(`${locale} デモは24件のID・リンクを保ち、見出しと検索例を切り替える`, (t) => {
    const original = currentLanguage();
    t.after(() => setLanguage(original));
    setLanguage('ja');
    const japanese = demoPosts();
    setLanguage(locale);
    const items = demoPosts();
    const examples = demoSearchExamples(true);
    const withoutArticles = demoSearchExamples(false);
    assert.equal(examples.terms[0], article);
    assert.ok(examples.tip.includes(article));
    assert.deepEqual(withoutArticles.terms, examples.terms.slice(1));
    assert.ok(!withoutArticles.tip.includes(article));
    for (const term of searches) assert.ok(withoutArticles.terms.includes(term), term);
    assert.equal(items.length, 24);
    assert.deepEqual(identities(items), identities(japanese));
    const first = items[0];
    assert.ok(first.kind === 'bookmark');
    assert.equal(first.title, title);
    assert.ok(first.tags.includes(tag));
    if (locale === 'en') {
      assert.doesNotMatch(JSON.stringify(items), /[ぁ-んァ-ン一-龠]/u);
      assert.match(first.text, /five cafés/i);
    } else if (locale !== 'ja') {
      assert.doesNotMatch(JSON.stringify(items), /[ぁ-んァ-ン]/u);
    }

    const links = items.flatMap((item) =>
      item.kind === 'post'
        ? (item.textLinks ?? []).map(({ start, end, url }) => [item.text.slice(start, end), url])
        : [],
    );
    assert.deepEqual(links, [
      ['machi-note.example/kissa/mor…', first.url],
      ['machi-note.example/kissa/morning…', first.url + '?utm_source=x'],
    ]);

    for (const text of [
      ...searches,
      'Bluesky',
      'Misskey',
      'Instagram',
      'Facebook',
      'TikTok',
      // SNS名はアプリの起動時に決まる。各言語での起動はブラウザでも確認する。
      socialName('niconico'),
      socialName('seiga'),
      'Mastodon',
      'Threads',
      'Reddit',
    ]) {
      assert.ok(filterPosts(items, { text }).length, text);
    }
    if (locale !== 'ja') {
      const [coffee, , watercolor, reading] = searches;
      const ids = (text: string) => filterPosts(items, { text }).map((item) => item.id);
      assert.deepEqual(ids(coffee), ['demo-1', 'demo-2', 'demo-8']);
      assert.deepEqual(ids(watercolor), ['demo-20']);
      const books = ids(reading);
      assert.ok(books.includes('demo-11'));
      assert.ok(!books.includes('demo-1'));
    }

    // デモをまた開くと例文に戻り、表示言語を切り替えても元の作例は変わらない。
    first.tags.push('test');
    assert.ok(!demoPosts()[0].tags.includes('test'));
    setLanguage('ja');
    assert.deepEqual(demoPosts(), japanese);
  });

  test(`${locale} デモの本文だけにある検索例は記事2件から元の記事を特定する`, async (t) => {
    const original = currentLanguage();
    t.after(() => setLanguage(original));
    setLanguage(locale);
    const items = demoPosts();
    const pages = items
      .filter((post) => post.kind === 'bookmark')
      .filter((post) => demoArticles.get(post.url));
    assert.deepEqual(
      pages.map((page) => page.id),
      ['demo-1', 'demo-10'],
    );
    const prepared = await Promise.all(
      pages.map((page) => {
        const text = demoArticles.get(page.url)!;
        if (locale === 'en') assert.doesNotMatch(text, /[ぁ-んァ-ン一-龠]/u);
        else if (locale !== 'ja') assert.doesNotMatch(text, /[ぁ-んァ-ン]/u);
        return prepareArticle(page.id, { text, truncated: false });
      }),
    );
    const indexes = new Map(prepared.map(({ index }) => [index.id, index]));
    const bodies = new Map(prepared.map(({ index, body }) => [index.id, body]));
    assert.equal(filterPosts(items, { text: article }).length, 0);
    const hits = await searchArticles(
      pages,
      indexes,
      article,
      async (ids) => ids.map((id) => bodies.get(id)),
      new AbortController().signal,
    );
    assert.deepEqual(filterPosts(items, { text: article }, hits, indexes), [pages[0]]);
    assert.deepEqual(filterPosts(items, { kind: 'articles', tags: [tag], text: article }, hits, indexes), [
      pages[0],
    ]);
  });
}
