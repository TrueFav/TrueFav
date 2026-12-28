// Web版をビルド後、使い捨ての保存領域と架空のカードだけで試す。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const web = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const origin = 'https://truefav.invalid';
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.TRUEFAV_CHROME || undefined,
  proxy: { server: 'http://127.0.0.1:1' },
});
const counts = { journal: 2, collection: 3, bookmarks: 2, knowledge: 2, reading: 2, travel: 2, ai: 2 };

// 通常デモでは、実際に表示した検索例を一つずつ押す。本文の一致は非同期で届く。
async function checkSearchExamples(page, lang) {
  await page.setViewportSize({ width: 1366, height: 840 });
  await page.goto(origin + '/index.html?demo=1&lang=' + lang);
  const cards = page.locator('.post-card');
  await cards.first().waitFor();
  const hint = await page.locator('.sidebar-tip p').innerText();
  const buttons = page.locator('.demo-examples .demo-term');
  const terms = await buttons.allTextContents();
  assert.ok(terms.length && terms[0] && hint.includes(terms[0]), lang + ' sidebar search');
  for (const [i, term] of terms.entries()) {
    await buttons.nth(i).click();
    await page.getByRole('button', { name: term, exact: true, pressed: true }).first().waitFor();
    assert.equal(await page.locator('input[type=search]').first().inputValue(), term);
    assert.ok(await cards.count(), lang + ' / ' + term);
    if (i === 0)
      assert.ok((await cards.locator('.article-excerpt span').first().textContent()).includes(term));
  }
  console.log('PASS', lang, terms.length, 'search examples');
}

async function run(lang) {
  const page = await browser.newPage({ locale: 'en-US', offline: true, serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    const file = url.pathname.slice(1) || 'index.html';
    if (url.origin !== origin || !/^(?:(?:assets|icons)\/)?[\w.-]+$/.test(file)) {
      errors.push(url.origin);
      return route.abort();
    }
    return route.fulfill({ path: resolve(web, file) });
  });
  page.setDefaultTimeout(8000);
  const panel = page.locator('.style-demo');
  const detail = page.locator('dialog[open] .detail-read');
  const grid = page.locator('.post-card');

  for (const [style, count] of Object.entries(counts)) {
    const scenario = lang + ' / ' + style;
    await page.goto(origin + '/index.html?demo=1&style=' + style + '&lang=' + lang);
    await panel.waitFor();
    await grid.nth(count - 1).waitFor({ state: 'attached' });
    assert.equal(await grid.count(), count, scenario);
    assert.equal(await panel.getAttribute('data-style'), style, scenario);
    assert.equal(await page.locator('.sidebar-tip, .demo-examples').count(), 0, scenario);
    assert.equal(
      await panel.locator('a').getAttribute('href'),
      './guide/' + (lang === 'ja' ? '' : lang + '/') + '#use-cases-' + style,
      scenario,
    );
    for (const width of [1366, 320]) {
      await page.setViewportSize({ width, height: 840 });
      assert.equal(
        await panel.evaluate(
          (box) =>
            box.scrollWidth <= box.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        true,
        scenario + ' ' + width,
      );
    }
    await panel.locator('.style-demo-try').click();
    if (style === 'collection' || style === 'bookmarks') {
      await grid.nth(count - 1).waitFor({ state: 'detached' });
      assert.equal(await grid.count(), count - 1, scenario);
      if (style === 'bookmarks') {
        const term = await page.locator('input[type=search]').first().inputValue();
        assert.ok(term && (await panel.locator('p').first().innerText()).includes(term), scenario);
        assert.ok((await panel.locator('.style-demo-try').innerText()).includes(term), scenario);
      }
    } else if (style === 'ai') {
      assert.ok((await panel.locator('[role=status]').innerText()).length > 20);
    } else {
      await detail.waitFor();
      if (style === 'travel' || style === 'knowledge') await detail.locator('button').first().click();
      if (style === 'travel' || style === 'journal') {
        const task = detail.locator('input[type=checkbox]').first();
        assert.equal(await task.isChecked(), false);
        await task.check();
        await detail.locator('input[type=checkbox]:checked').waitFor();
        await page.reload();
        await grid.first().waitFor();
        assert.equal(await grid.locator('input[type=checkbox]:checked').count(), 0);
      } else if (style === 'knowledge') {
        await detail
          .getByText(/auto-fit/)
          .first()
          .waitFor();
      } else {
        await detail.locator('.detail-article summary').click();
        await detail.locator('.detail-article p:not(:empty)').waitFor();
      }
    }
    assert.deepEqual(
      await page.evaluate(async () => [
        localStorage.getItem('truefav-language'),
        (await indexedDB.databases()).length,
      ]),
      [null, 0],
      scenario,
    );
    assert.deepEqual(errors, [], scenario);
    console.log('PASS', scenario);
  }
  await checkSearchExamples(page, lang);
  if (lang === 'ja') {
    for (const args of ['&style=__proto__', '&style=journal&tour=1']) {
      await page.goto(origin + '/index.html?demo=1' + args);
      await grid.first().waitFor();
      assert.equal(await panel.count(), 0);
      assert.equal(await page.locator('.sidebar-tip').count(), 1);
      await page.locator('.demo-examples .demo-term').first().waitFor({ state: 'attached' });
      if (args.includes('tour=1')) await page.locator('.demo-tour').waitFor();
    }
  }
  assert.deepEqual(errors, [], lang);
  await page.close();
}
try {
  for (const lang of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW']) await run(lang);
} finally {
  await browser.close();
}
