// 実際の一覧から以前の本文を読み直す。試験ごとにブラウザを分け、通信は行わない。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

async function check(page, url) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(9000);
  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  const add = page.locator('.heading-actions .add-note');
  const form = page.locator('#note-form');
  const input = form.locator('textarea[name=memo]');
  const save = page.locator('button[form=note-form]');
  const card = page.locator('.post-grid .note-card').filter({ hasText: '観測会' });
  const edit = card.getByRole('button', { name: 'メモを編集', exact: true });
  const versions = page.locator('dialog.memo-revisions-dialog[open]');
  const screen = page.locator('dialog.note-directory[open]');
  async function fits(modal) {
    assert(
      await modal.evaluate((box) =>
        [box, box.querySelector('.dialog-body'), box.querySelector('.dialog-footer')].every(
          (n) => n.scrollWidth <= n.clientWidth + 1,
        ),
      ),
    );
  }
  async function create(name, text) {
    await add.click();
    await form.locator('input[name=title]').fill(name);
    await input.fill(text);
    await save.click();
    await form.waitFor({ state: 'detached' });
  }
  const original = '初稿🪐 [[予定]] [[行き方]]\n<img src=https://example.org/never>';
  const latest = '改訂🪐';
  const unsaved = '未保存の下書き [[予定]]';
  const amended = original + '\n\n追記';
  await create('予定', '集合時刻');
  await create('観測会', original);
  await edit.click();
  await input.fill(latest);
  await save.click();
  await form.waitFor({ state: 'detached' });
  await page
    .locator('.post-grid .note-card')
    .filter({ hasText: '集合時刻' })
    .getByRole('button', { name: 'メモを編集', exact: true })
    .click();
  await form.locator('input[name=title]').fill('出発予定');
  await save.click();
  await form.waitFor({ state: 'detached' });
  await create('予定', '別の約束');
  await page.reload();
  await edit.click();
  await form.locator('.markdown-expand').click();
  const wide = page.locator('dialog.markdown-workspace');
  const draft = wide.locator('textarea[name=memo]');
  await draft.fill(unsaved);
  await wide.locator('.memo-revisions').click();
  await versions.waitFor();
  await fits(versions);
  assert.equal(await versions.locator('pre').first().textContent(), original);
  assert.equal(await versions.locator('pre').last().textContent(), unsaved);
  assert.equal(await versions.locator('img').count(), 0);
  await versions.locator('.memo-revisions-restore').click();
  await versions.waitFor({ state: 'detached' });
  assert.equal(await draft.inputValue(), original);
  const preview = wide.locator('.markdown-preview');
  assert.match(await preview.innerText(), /出発予定/);
  await wide.locator('.markdown-undo').click();
  assert.equal(await draft.inputValue(), unsaved);
  assert.doesNotMatch(await preview.innerText(), /出発予定/);
  await wide.locator('.markdown-redo').click();
  await draft.fill(amended);
  assert.match(await preview.innerText(), /出発予定/);
  await wide.locator('.markdown-save').click();
  await form.waitFor({ state: 'detached' });
  await card.getByText('初稿', { exact: false }).first().waitFor();
  if (!(await page.locator('.settings-button').isVisible()))
    await page.locator('.breadcrumbs button').first().click();
  await page.locator('.note-directory-nav').click();
  await screen.waitFor();
  await fits(screen);
  const subset = (value) => screen.locator('button[data-group=' + value + ']');
  const rows = screen.locator('.note-directory-results li');
  assert.equal(await rows.count(), 1);
  await rows.locator('.note-directory-open').last().click();
  const reader = page.locator('dialog.markdown-reader[open]');
  await reader.getByText('集合時刻').waitFor();
  await page.keyboard.press('Escape');
  await reader.waitFor({ state: 'detached' });
  await subset('noOutgoing').click();
  assert.equal(await rows.count(), 2);
  assert.equal(await rows.filter({ hasText: '出発予定' }).count(), 1);
  await subset('noIncoming').click();
  assert.equal(await rows.count(), 2);
  assert.equal(await rows.filter({ hasText: '観測会' }).count(), 1);
  assert.equal(await rows.filter({ hasText: '出発予定' }).count(), 0);
  await subset('missing').click();
  assert.match(await rows.innerText(), /行き方/);
  await screen.getByRole('searchbox').fill('無関係');
  assert.equal(await rows.count(), 0);
  await screen.getByRole('searchbox').fill('行き方');
  await rows.locator('.button').click();
  assert.equal(await input.inputValue(), amended);
  await form.locator('.memo-revisions').click();
  assert.equal(await versions.locator('pre').first().textContent(), latest);
  page.once('dialog', (dialog) => dialog.accept());
  await versions.locator('.memo-revisions-clear').click();
  await versions.waitFor({ state: 'detached' });
  await form.locator('.memo-revisions').click();
  await versions.getByText('まだ変更履歴がありません。').waitFor();
  assert.equal(await input.inputValue(), amended);
  assert.deepEqual(errors, []);
  console.log(
    'PASS',
    new URL(url).protocol,
    page.viewportSize().width,
    'versions, comparison, undo, reload, references, unresolved, editor, clear',
  );
}

const base = 'https://truefav.invalid';
const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME || undefined,
  headless: true,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  for (const width of [1280, 320]) {
    const page = await browser.newPage({
      locale: 'ja-JP',
      viewport: { width, height: 800 },
      hasTouch: width < 500,
      isMobile: width < 500,
      offline: true,
      serviceWorkers: 'block',
    });
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.slice(1) || 'index.html';
      if (url.origin !== base || !/^(?:(?:assets|icons)\/)?[\w-][\w.-]*$/.test(path)) return route.abort();
      return route.fulfill({ path: resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist', path) });
    });
    await check(page, base);
    await page.close();
  }
} finally {
  await browser.close();
}
const extension = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), {
  width: 1280,
  height: 800,
});
try {
  await extension.route(/^https?:/, (route) => route.abort());
  const worker = extension.serviceWorkers()[0] ?? (await extension.waitForEvent('serviceworker'));
  await check(await extension.newPage(), new URL('/index.html', worker.url()).href);
} finally {
  await extension.close();
}
