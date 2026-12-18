// 保存前のマイタグを、架空のURLとクラウドのリンクだけで確認する。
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
  page.setDefaultTimeout(8000);
  await page.goto(url);
  const dialog = page.locator('dialog[open]');
  const tags = dialog.locator('.draft-tags');
  const input = tags.locator('input[name=tags]');
  const chips = tags.locator('.editable-tag');
  const cards = page.locator('.post-grid .post-card');
  const article = cards.filter({ hasText: '散策ガイド' });
  const file = cards.filter({ hasText: '経路図.pdf' });
  const addUrl = page.locator('.empty-state').getByRole('button', { name: 'URLを貼り付ける' });
  const addFile = page.locator('.heading-actions .add-file');
  const cancel = dialog.getByRole('button', { name: 'キャンセル', exact: true });
  const mode = url === origin ? 'web' : 'extension';

  async function screenshot(kind) {
    await tags.evaluate((field) => field.scrollIntoView({ block: 'center' }));
    await page.screenshot({
      path: `test-results/add-tags/${mode}-${page.viewportSize().width}-${kind}.png`,
      animations: 'disabled',
    });
  }

  async function checkWidth() {
    for (const area of [tags, dialog.locator('form'), dialog]) {
      assert.ok(await area.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'タグ欄の横はみ出し');
    }
  }

  async function checkCard(card, expected, site) {
    await card.waitFor();
    const actual = await card.locator('.card-tags .tag-pill').allTextContents();
    assert.deepEqual(actual.sort(), [...expected].sort());
    // 保存元サイトは自動で付いたまま、マイタグとは別の欄に表示する。
    await card.locator('.add-tag').click();
    const source = dialog.locator('.edit-source-site');
    assert.ok(await source.locator('input').isChecked());
    assert.equal(await source.locator('span').last().textContent(), site);
    await cancel.click();
    await dialog.waitFor({ state: 'detached' });
  }

  await addUrl.click();
  await input.fill('破棄するタグ');
  await input.press('Enter');
  await chips.waitFor();
  await cancel.click();
  await addUrl.click();
  assert.equal(await input.inputValue(), '');
  assert.equal(await chips.count(), 0);
  await dialog.locator('#bookmark-form input[type=url]').fill('https://walks.example/guide');
  await dialog.getByLabel('タイトル', { exact: true }).fill('散策ガイド');

  // 変換の確定ではタグを作らず、その次の Enter でもフォームを送信しない。
  await input.fill('散歩');
  await input.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true });
  assert.equal(await input.inputValue(), '散歩');
  assert.equal(await chips.count(), 0);
  await input.press('Enter');
  assert.deepEqual(await chips.allTextContents(), ['散歩']);
  await input.fill('写真、散歩,一時');
  await tags.getByRole('button', { name: '追加', exact: true }).click();
  assert.deepEqual(await chips.allTextContents(), ['散歩', '写真', '一時']);
  await chips.filter({ hasText: '一時' }).click();
  const longTag = 'abcde'.repeat(16);
  await input.fill(longTag);
  await input.press('Enter');
  await checkWidth();
  await chips.filter({ hasText: longTag }).click();
  await input.fill('参考資料');
  await screenshot('url');
  await dialog.getByRole('button', { name: '保存する', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await article.waitFor();
  await page.reload();
  await checkCard(article, ['散歩', '写真', '参考資料'], 'walks.example');

  await addFile.click();
  const fileForm = dialog.locator('#cloud-file-form');
  await fileForm.locator('[name=url]').fill('https://drive.google.com/file/d/fixture-map/view');
  await fileForm.locator('[name=title]').fill('経路図.pdf');
  const suggestions = tags.locator('.tag-pill');
  assert.equal(await suggestions.filter({ hasText: 'walks.example' }).count(), 0);
  await suggestions.filter({ hasText: '散歩' }).click();
  assert.deepEqual(await chips.allTextContents(), ['散歩']);
  await checkWidth();
  await input.fill('地図');
  await screenshot('file');
  await dialog.getByRole('button', { name: 'リンクを登録', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await file.waitFor();
  await page.reload();
  await checkCard(file, ['散歩', '地図'], 'drive.google.com');
  assert.equal(await cards.count(), 2);

  // マイタグはカードから絞り込み、検索欄ではタイトルも組み合わせる。
  await article.locator('.card-tags .tag-pill').filter({ hasText: '散歩' }).click();
  await page.getByRole('searchbox').fill('経路図');
  await article.waitFor({ state: 'hidden' });
  await file.waitFor();
  await page.getByRole('searchbox').fill('');
  await article.waitFor();
  await file.locator('.card-tags .tag-pill').filter({ hasText: '地図' }).click();
  await article.waitFor({ state: 'hidden' });
  await file.waitFor();

  if (url === origin) {
    const share = 'https://trips.example/night';
    const title = '展望台の案内';
    const shared = cards.filter({ hasText: title });
    await page.goto(origin + '/index.html#' + new URLSearchParams({ share, title }));
    await dialog.getByRole('heading', { name: '共有されたリンクを保存' }).waitFor();
    assert.equal(page.url(), origin + '/index.html');
    assert.equal(await dialog.locator('#bookmark-form input[type=url]').inputValue(), share);

    // 候補を選んだときに、区切りの前のタグは残し、最後の変換途中の語だけを置き換える。
    await input.fill('夜景，散');
    await suggestions.filter({ hasText: '散歩' }).click();
    assert.deepEqual(await chips.allTextContents(), ['夜景', '散歩']);
    assert.equal(await input.inputValue(), '');
    const save = dialog.getByRole('button', { name: '保存する', exact: true });
    const excess = Array.from({ length: 31 }, (_, i) => '候補' + i).join(',');
    await input.fill(excess);
    await save.click();
    await dialog.locator('.toast.error').filter({ hasText: '32個' }).waitFor();
    assert.equal(await input.inputValue(), excess);
    assert.deepEqual(await chips.allTextContents(), ['夜景', '散歩']);
    assert.equal(await shared.count(), 0);
    await input.fill('休日');
    await save.click();
    await dialog.waitFor({ state: 'detached' });
    await shared.waitFor();
    await page.reload();
    await checkCard(shared, ['夜景', '散歩', '休日'], 'trips.example');
    assert.equal(await cards.count(), 3);
  }
  assert.deepEqual(errors, []);
  console.log('PASS', new URL(url).protocol, page.viewportSize().width, 'URL and file tags before save');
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
      const file = url.pathname.slice(1) || 'index.html';
      if (url.origin !== origin || !/^(?:(?:assets|icons)\/)?[\w-][\w.-]*$/.test(file)) return route.abort();
      return route.fulfill({ path: resolve(root, file) });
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
