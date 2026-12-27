// 隔離した保存領域で架空のメモを1件だけ保存し、案内の再開と検索の達成条件を確認する。
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const web = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const extension = resolve(process.env.TRUEFAV_BUILD || 'dist');
const origin = 'https://truefav.invalid';
const output = 'test-results/onboarding';
const desktop = { width: 1366, height: 900 };
const phone = { width: 320, height: 820 };
const phrases = {
  ja: ['何をしたいですか？', '見つかりました！', '窓際'],
  en: ['What would you like to do?', 'Found it!', 'window'],
  ko: ['무엇을 하고 싶으세요?', '찾았어요!', '창가'],
  'zh-CN': ['你想做什么？', '找到了！', '窗边'],
  'zh-TW': ['你想做什麼？', '找到了！', '窗邊'],
};
await mkdir(output, { recursive: true });

async function check(page, url, lang, edition) {
  const errors = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((language) => localStorage.setItem('truefav-language', language), lang);
  const [title, success, keyword] = phrases[lang];
  const welcome = page.locator('.empty-state .onboarding-welcome');
  const choices = welcome.locator('.onboarding-goals');
  const pick = (id) => welcome.locator('[data-goal="' + id + '"]');
  const guide = page.locator('dialog[open] .onboarding-guide');
  const hint = page.locator('.onboarding-hint');
  const search = page.getByRole('searchbox');
  const card = page.locator('.post-grid .note-card');
  const memo = 'Bluebird Café · ' + keyword;
  const progress = () => page.evaluate(() => JSON.parse(localStorage.getItem('truefav:onboarding:1')));

  async function capture(stage, panel) {
    // 同じ状態を2つの幅で検証する。スクリーンショットごとに新しいカードを作らない。
    for (const viewport of edition === 'web' ? [desktop, phone] : [phone, desktop]) {
      await page.setViewportSize(viewport);
      await page.evaluate(() => document.fonts.ready.then(() => {}));
      await panel.scrollIntoViewIfNeeded();
      const clipped = await panel.evaluate((root) => {
        const nodes = [document.documentElement, root, ...root.querySelectorAll('button, p, h2, h3')];
        return nodes
          .filter((node) => node.clientWidth && node.scrollWidth > node.clientWidth + 2)
          .map((node) => [node.className, node.scrollWidth, node.clientWidth]);
      });
      const name = [edition, lang, viewport.width, stage].join('-');
      assert.deepEqual(clipped, [], name);
      await page.screenshot({ path: resolve(output, name + '.png'), animations: 'disabled' });
    }
  }

  async function openGuide() {
    const menu = page.locator('.breadcrumbs .icon-button').first();
    if ((await menu.isVisible()) && !(await page.locator('.sidebar.open').count())) {
      await menu.click();
      await page.locator('.sidebar.open').waitFor();
    }
    await page.locator('.settings-button').click();
    await page.locator('dialog[open] .onboarding-open').click();
    await guide.waitFor();
  }
  async function closeGuide() {
    await page.keyboard.press('Escape');
    await guide.waitFor({ state: 'detached' });
  }

  await page.goto(url);
  await choices.waitFor();
  assert.equal(await welcome.locator('h2').innerText(), title);
  assert.equal(await choices.locator('button').count(), 5);
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await capture('welcome', page.locator('.empty-state'));
  const initialTip = await welcome.locator('.onboarding-tip').innerText();
  const styles = welcome.locator('.onboarding-styles');
  const style = styles.locator('select');
  assert.equal(await style.isVisible(), false);
  assert.equal(await styles.locator('option').count(), 7);
  await pick('social').press('Space');
  assert.equal(await style.inputValue(), 'collection');
  await pick('notes').press('Enter');
  assert.equal(await style.inputValue(), 'journal');
  assert.equal(await choices.locator('[aria-pressed=true]').count(), 2);
  assert.equal(await welcome.getAttribute('data-primary-goal'), 'notes');
  assert.notEqual(await welcome.locator('.onboarding-tip').innerText(), initialTip);
  assert.equal(await page.locator('dialog[open]').count(), 0);
  assert.equal(await page.locator('.post-card').count(), 0);
  await capture('goals', page.locator('.empty-state'));
  await styles.locator('summary').press('Enter');
  const selected = await progress();
  const stories = new Set();
  for (const id of ['journal', 'knowledge', 'collection', 'ai', 'travel', 'reading', 'bookmarks']) {
    await style.selectOption(id);
    stories.add(await styles.locator('.style-story').innerText());
    assert.match(await styles.locator('.style-devices').innerText(), /Google.*Dropbox/);
    assert.ok(await styles.locator('.style-start').isVisible());
  }
  assert.equal(stories.size, 7);
  await capture('styles', styles);
  assert.deepEqual(await progress(), selected);
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await page.reload();
  await choices.waitFor();
  assert.equal(await pick('social').getAttribute('aria-pressed'), 'true');
  assert.equal(await pick('notes').getAttribute('aria-pressed'), 'true');

  await welcome.locator('.onboarding-skip').click();
  await choices.waitFor({ state: 'hidden' });
  assert.ok(await styles.isHidden());
  await page.reload();
  await welcome.waitFor();
  assert.ok(await choices.isHidden());
  assert.ok(await page.locator('.empty-state .first-url').isVisible());
  assert.ok(await page.locator('.empty-state .first-note').isVisible());
  await openGuide();
  const guideStyle = guide.locator('.onboarding-styles select');
  assert.equal(await guideStyle.inputValue(), 'journal');
  await guideStyle.selectOption('reading');
  await guide.locator('.style-start').click();
  await page.locator('.daily-dialog[open]').waitFor();
  await page.keyboard.press('Escape');
  await openGuide();
  assert.equal(await guide.locator('.onboarding-progress .complete').count(), 0);
  assert.ok(await guide.locator('.onboarding-stop').isHidden());
  await guide.locator('[data-goal=transfer]').click();
  await guide.locator('.onboarding-restart').click();
  await closeGuide();
  await choices.waitFor();
  assert.equal(await welcome.getAttribute('data-primary-goal'), 'transfer');
  assert.equal(await page.locator('.empty-restore[open]').count(), 0);
  await pick('transfer').click();
  assert.equal(await welcome.getAttribute('data-primary-goal'), 'notes');

  await page.locator('.empty-state .first-note').click();
  await page.locator('#note-form textarea[name=memo]').fill(memo);
  await page.locator('dialog[open] button[type=submit][form=note-form]').click();
  await card.waitFor();
  assert.ok((await card.innerText()).includes(keyword));
  const trySearch = hint.locator('[data-step=search]');
  await trySearch.waitFor();
  await capture('search', hint);
  await trySearch.click();
  assert.ok(await search.evaluate((input) => document.activeElement === input));
  assert.equal((await progress()).found, false);
  await search.fill('no-matches-258');
  await page.locator('.search-empty').waitFor();
  assert.equal((await progress()).found, false);
  await search.fill(keyword);
  await card.waitFor();
  await page.locator('.onboarding-hint[data-tip=found]').waitFor();
  assert.equal(await hint.locator('strong').innerText(), success);
  const state = await progress();
  assert.equal(state.found, true);
  assert.ok(state.done.includes('search'));
  assert.ok(!JSON.stringify(state).includes(keyword));
  await capture('found', hint);

  await search.fill('');
  await hint.waitFor({ state: 'hidden' });
  await openGuide();
  assert.equal(await guide.locator('.onboarding-progress .complete').count(), 2);
  await capture('guide', guide);
  await guide.locator('.onboarding-stop').click();
  await closeGuide();
  await page.reload();
  await card.waitFor();
  assert.ok(await hint.isHidden());
  assert.equal((await progress()).skipped, true);
  await openGuide();
  await guide.locator('.onboarding-restart').click();
  await closeGuide();
  await trySearch.waitFor();
  assert.equal(await card.count(), 1);
  assert.ok((await card.innerText()).includes(keyword));
  assert.deepEqual(errors, []);
  console.log('PASS', edition, lang, '320/1366px, goals, skip, real note search, progress and restart');
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME || undefined,
  headless: true,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  for (const lang of Object.keys(phrases)) {
    const page = await browser.newPage({
      locale: lang,
      viewport: desktop,
      offline: true,
      serviceWorkers: 'block',
    });
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      const file = url.pathname.slice(1) || 'index.html';
      if (url.origin !== origin || !/^(?:(?:assets|icons)\/)?[\w-][\w.-]*$/.test(file)) return route.abort();
      return route.fulfill({ path: resolve(web, file) });
    });
    await check(page, origin, lang, 'web');
    await page.close();
  }
} finally {
  await browser.close();
}

for (const lang of Object.keys(phrases)) {
  const context = await launchFixture('', extension, desktop);
  try {
    await context.route(/^https?:/, (route) => route.abort());
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await check(await context.newPage(), new URL('/index.html', worker.url()).href, lang, 'extension');
  } finally {
    await context.close();
  }
}
