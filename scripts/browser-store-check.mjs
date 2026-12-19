// 掲載候補には同梱デモだけを使う。普段のプロファイルや接続設定、外部サイトは開かない。
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const extension = process.argv.includes('--extension');
const all = process.argv.includes('--all-languages');
const output =
  process.env.TRUEFAV_STORE_OUTPUT || (extension ? 'test-results/store-extension' : 'test-results/store');
const samples = {
  ja: {
    images: '画像',
    article: 'ネルドリップ',
    coffee: '自家焙煎',
    title: '次の本の表紙に使いたい色',
    memo: '夕焼けのオレンジと、水面に残る深い青。\n空と湖の境目に、細い光の帯を一本だけ残したい。\n\nタイトルは白い文字で。夜の青にも重ねてみる。',
    tags: ['表紙', '配色', 'アイデア'],
  },
  en: {
    images: 'Images',
    article: 'cloth filter',
    coffee: 'coffee',
    title: 'Colors for my next book cover',
    memo: 'Sunset orange and the deep blue of the lake.\nLeave a thin line of light where the sky meets the water.\n\nTry the title in white against the blue.',
    tags: ['Cover', 'Color', 'Ideas'],
  },
  ko: {
    images: '이미지',
    article: '융 필터',
    coffee: '커피',
    title: '다음 책 표지에 쓸 색',
    memo: '노을의 주황빛과 호수에 남은 짙은 파란색.\n하늘과 호수가 만나는 자리에 가느다란 빛 한 줄을 남기자.\n\n제목은 흰색으로. 짙은 파란색 위에 얹어 보자.',
    tags: ['표지', '배색', '아이디어'],
  },
  'zh-CN': {
    images: '图片',
    article: '绒布滤网',
    coffee: '咖啡',
    title: '下一本书的封面配色',
    memo: '把晚霞的橙色和湖水的深蓝放在一起。\n在天空和湖面的交界处，留下一线细细的光。\n\n书名用白字，试试放在深蓝色的背景上。',
    tags: ['封面', '配色', '灵感'],
  },
  'zh-TW': {
    images: '圖片',
    article: '絨布濾網',
    coffee: '咖啡',
    title: '下一本書的封面配色',
    memo: '把晚霞的橘色和湖水的深藍放在一起。\n在天空和湖面的交界處，留下一道細細的光。\n\n書名用白字，試著放在深藍色的背景上。',
    tags: ['封面', '配色', '靈感'],
  },
};
const viewport = { width: 1280, height: 800 };
// 空のプロファイル名を渡すと、Playwrightが一時フォルダーを作り、終了時に片付ける。
const fixture = extension
  ? await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), viewport)
  : null;
const browser = fixture
  ? null
  : await chromium.launch({ headless: true, executablePath: process.env.TRUEFAV_CHROME });
try {
  const context =
    fixture ??
    (await browser.newContext({
      locale: 'ja-JP',
      timezoneId: 'Asia/Tokyo',
      viewport,
      deviceScaleFactor: 1,
      serviceWorkers: 'block',
      offline: true,
      reducedMotion: 'reduce',
    }));
  let origin = 'https://truefav-store.example';
  if (fixture) {
    await context.setOffline(true);
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    origin = 'chrome-extension://' + new URL(worker.url()).host;
  }

  const errors = [];
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (fixture && url.startsWith(origin + '/')) return route.continue();
    const { origin: site, pathname } = new URL(url);
    if (fixture || site !== origin || !/^\/(?:index\.html|(?:icons|assets)\/[\w.-]+)$/.test(pathname)) {
      errors.push('同梱ファイル以外へのリクエストがありました。');
      return route.abort();
    }
    return route.fulfill({ path: resolve('web-dist', pathname.slice(1)) });
  });
  const page = context.pages()[0] ?? (await context.newPage());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  page.setDefaultTimeout(10000);
  page.on('pageerror', (error) => errors.push(error.message));

  const grid = page.locator('.post-grid');
  const cards = grid.locator('.post-card');
  const example = (term) => page.locator('.demo-term').getByText(term, { exact: true });

  for (const [lang, sample] of Object.entries(samples)) {
    if (!all && lang !== 'ja') continue;
    const folder = all ? resolve(output, lang) : resolve(output + '-ja');
    const entry = origin + '/index.html?demo=1' + (all ? '&lang=' + lang : '');
    await mkdir(folder, { recursive: true });
    async function capture(name) {
      assert.equal(await page.locator('html').getAttribute('lang'), lang);
      assert.equal(page.url(), entry);
      assert.equal(context.pages().length, 1);
      await page.mouse.move(1, 1);
      await page.evaluate(async () => {
        await document.fonts.ready;
        const visibleImages = [...document.images].filter((image) => {
          const rect = image.getBoundingClientRect();
          return rect.width > 0 && rect.bottom > 0 && rect.top < innerHeight && image.currentSrc;
        });
        await Promise.all(visibleImages.map((image) => image.decode()));
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      });
      assert.equal(await page.locator('.toast:visible').count(), 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.deepEqual(errors, []);
      const png = await page.screenshot({ path: resolve(folder, name + '.png'), animations: 'disabled' });
      assert.equal(png.readUInt32BE(16), viewport.width);
      assert.equal(png.readUInt32BE(20), viewport.height);
      assert.equal(png[24], 8);
      assert.equal(png[25], 2);
    }

    async function gallery() {
      await page.goto(entry);
      await cards.nth(23).waitFor();
      assert.equal(await cards.count(), 24);
      await page.locator('.filter-row').getByText(sample.images, { exact: true }).click();
      await grid.locator('.attached-preview').first().waitFor();
    }
    await gallery();
    await page
      .locator('.filter-row')
      .evaluate((row) => window.scrollBy(0, row.getBoundingClientRect().top - 15));
    await grid.locator('img').first().waitFor();
    await grid.locator('.attached-preview img').first().waitFor();
    await capture('01-gallery');

    await example(sample.article).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await grid.locator('.article-excerpt mark').first().waitFor();
    assert.equal(await cards.count(), 1);
    if (lang === 'en')
      assert.equal((await grid.locator('.related-button').innerText()).trim(), '2 posts link to this page');
    await page.locator('.layout-switch button[data-layout="compact"]').click();
    await capture('02-search');

    await page.locator('.layout-switch button[data-layout="cards"]').click();
    await example(sample.coffee).click();
    const linkedPost = cards.filter({ hasText: '@coffee_sample' }).first();
    if (lang === 'en')
      assert.equal((await linkedPost.locator('.related-button').innerText()).trim(), '1 related bookmark');
    await linkedPost.locator('.related-button').click();
    await page.locator('dialog .bookmark-card').waitFor();
    await capture('03-related');
    await page.keyboard.press('Escape');

    await gallery();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('.heading-actions .add-note').click();
    const form = page.locator('dialog[open] #note-form');
    await form.locator('input[name=title]').fill(sample.title);
    await form.locator('textarea[name=memo]').fill(sample.memo);
    const tags = form.locator('input[name=tags]');
    await tags.fill(sample.tags.join(', '));
    await tags.press('Enter');
    await tags.blur();
    for (const tag of sample.tags)
      await form.locator('.edit-tags').getByText(tag, { exact: true }).first().waitFor();
    const save = page.locator('dialog[open] button[form="note-form"]');
    assert.ok(await save.isEnabled());
    const rect = await save.boundingBox();
    assert.ok(rect && rect.y + rect.height <= viewport.height);
    assert.ok(await form.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await capture('04-memo');
    assert.deepEqual(errors, []);
    console.log(`PASS: 4 ${lang} demo screenshots in ${folder}, 1280 × 800, offline.`);
  }
} finally {
  await (fixture ?? browser).close();
}
