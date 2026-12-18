// URLを持たないメモを、通信を遮断したWeb版と拡張の一時プロファイルで確認する。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const desktop = { width: 1366, height: 900 };
const phone = { width: 390, height: 844 };
const origin = 'https://truefav.invalid';
const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');

async function check(page, url) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (new URL(request.url()).hostname === 'notes.truefav.invalid') errors.push('内部URLへの通信');
  });
  page.setDefaultTimeout(8000);
  const size = page.viewportSize();
  const shot = (name) =>
    page.screenshot({
      path:
        'test-results/notes/' + new URL(url).protocol.slice(0, -1) + '-' + size.width + '-' + name + '.png',
      animations: 'disabled',
    });
  const add = page.locator('.heading-actions .add-note');
  const modal = page.locator('dialog[open]');
  const form = modal.locator('#note-form');
  const memo = form.locator('textarea[name=memo]');
  const title = form.locator('input[name=title]');
  const tags = form.locator('input[name=tags]');
  const save = modal.getByRole('button', { name: '保存する', exact: true });
  const close = modal.getByRole('button', { name: '閉じる', exact: true });
  const cards = page.locator('.post-grid .post-card');
  const note = page.locator('.post-grid .note-card');
  const search = page.getByRole('searchbox');
  const edit = note.getByRole('button', { name: 'メモを編集', exact: true });
  const firstText = '電車で湖まで行く。\n夕方の水面をスケッチする。';
  const nextText = '湖畔は夕焼けの時間に訪ねる。';

  async function checkWidth() {
    const overflow = await page.evaluate(() => {
      const nodes = document.querySelectorAll(
        'html, .heading-actions, .heading-actions button, #note-form, .note-card, dialog[open]',
      );
      return [...nodes]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className || el.tagName);
    });
    assert.deepEqual(overflow, [], page.viewportSize().width + 'px');
  }

  async function checkNote(text, expectedTags) {
    await note.waitFor();
    assert.equal(await note.locator('.post-text').textContent(), text);
    assert.equal(await note.locator('.card-memo, .memo-editor, .original-link, a').count(), 0);
    assert.equal(await edit.count(), 1);
    assert.deepEqual(await note.locator('.card-tags .tag-pill').allTextContents(), expectedTags);
    assert.doesNotMatch(await note.innerHTML(), /notes\.truefav\.invalid/);
  }

  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  if (url === origin && size.width > 800) {
    for (const width of [320, 390, 540, 610, 801, 960, 1080, 1440]) {
      await page.setViewportSize({ ...size, width });
      await checkWidth();
    }
    await page.setViewportSize(size);
  }
  await add.click();
  assert.equal(await form.locator('input[type=url]').count(), 0);
  assert.ok(await save.isDisabled());
  await memo.fill('  \n ');
  assert.ok(await save.isDisabled());
  await memo.fill('保存しない下書き');
  await modal.getByRole('button', { name: 'キャンセル' }).click();
  await add.click();
  assert.equal(await memo.inputValue(), '');
  await memo.fill(firstText);
  await tags.fill('旅、スケッチ');
  await tags.press('Enter');
  await checkWidth();
  await shot('add');
  await save.click();
  await modal.waitFor({ state: 'detached' });
  await page.reload();
  await checkNote(firstText, ['旅', 'スケッチ']);

  await edit.click();
  assert.equal(await memo.inputValue(), firstText);
  assert.equal(await title.inputValue(), '');
  await title.fill('週末の予定');
  await memo.fill('');
  assert.ok(await save.isDisabled());
  await form.locator('.editable-tag').filter({ hasText: 'スケッチ' }).click();
  await tags.fill('夕景');
  await memo.fill(nextText);
  await memo.press('Control+Enter');
  await modal.waitFor({ state: 'detached' });
  assert.equal(await cards.count(), 1);
  await checkNote(nextText, ['旅', '夕景']);
  assert.equal(await note.locator('.page-title').textContent(), '週末の予定');
  await checkWidth();
  await shot('saved');

  await search.fill('notes.truefav.invalid');
  await note.waitFor({ state: 'hidden' });
  await search.fill('週末 夕焼け');
  await note.locator('mark').filter({ hasText: '夕焼け' }).waitFor();
  await page.locator('.filter-row').getByRole('button', { name: 'テキスト', exact: true }).click();
  await page.locator('.layout-switch [data-layout=compact]').click();
  await checkNote(nextText, ['旅', '夕景']);
  await checkWidth();
  await shot('compact');
  await search.fill('');
  await page.locator('.filter-row').getByRole('button', { name: 'すべて', exact: true }).click();
  await note.getByRole('button', { name: 'このメモを削除' }).click();
  await modal.getByRole('button', { name: 'ゴミ箱に移す', exact: true }).click();
  await page.locator('.empty-state').getByRole('button', { name: 'ゴミ箱を開く' }).click();
  await modal.locator('.trash-details').filter({ hasText: nextText }).waitFor();
  assert.doesNotMatch(await modal.innerHTML(), /notes\.truefav\.invalid/);
  await modal.getByRole('button', { name: '復元', exact: true }).click();
  await modal.locator('.trash-row').waitFor({ state: 'detached' });
  await close.last().click();
  await page.reload();
  await checkNote(nextText, ['旅', '夕景']);

  // デモ中に書いたメモは実データに含めない。
  await page.goto(url + '?demo=1');
  await cards.nth(23).waitFor();
  await add.click();
  await memo.fill('架空のメモ');
  await save.click();
  await note.waitFor();
  assert.equal(await cards.count(), 25);
  await page.goto(url);
  await checkNote(nextText, ['旅', '夕景']);
  assert.equal(await cards.count(), 1);
  assert.deepEqual(errors, []);
  console.log(
    'PASS',
    new URL(url).protocol,
    size.width,
    'URL-free note, edit, tags, search, compact, trash, restore, demo',
  );
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME || undefined,
  headless: true,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  for (const viewport of [desktop, phone]) {
    const page = await browser.newPage({
      locale: 'ja-JP',
      viewport,
      hasTouch: viewport === phone,
      isMobile: viewport === phone,
      offline: true,
      serviceWorkers: 'block',
    });
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.slice(1) || 'index.html';
      if (url.origin !== origin || !/^(?:(?:assets|icons)\/)?[\w-][\w.-]*$/.test(path)) return route.abort();
      return route.fulfill({ path: resolve(root, path) });
    });
    await check(page, origin);
    await page.close();
  }
} finally {
  await browser.close();
}

const extension = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), desktop);
try {
  await extension.route(/^https?:/, (route) => route.abort());
  const worker = extension.serviceWorkers()[0] ?? (await extension.waitForEvent('serviceworker'));
  await check(await extension.newPage(), new URL('/index.html', worker.url()).href);
} finally {
  await extension.close();
}
