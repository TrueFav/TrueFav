// 保存前のマイタグを、架空のURLとクラウドのリンクだけで確認する。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const desktop = { width: 1366, height: 900 };
const phone = { width: 390, height: 844 };
const narrowPhone = { width: 320, height: 568 };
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
  const target = dialog.locator('#bookmark-form input[type=url]');
  const desc = dialog.locator('#bookmark-form textarea[name=text]');
  const save = dialog.getByRole('button', { name: '保存する', exact: true });
  const visits = [];
  page.on('request', (request) => {
    if (new URL(request.url()).hostname === 'trips.example') visits.push(request.url());
  });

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
    // 保存元サイトはURLから判定し、マイタグの編集欄とは別に表示する。
    await card.locator('.add-tag').click();
    const source = dialog.locator('.edit-source-site');
    assert.equal(await source.locator('input').count(), 0);
    assert.equal(await source.locator('span').last().textContent(), site);
    await cancel.click();
    await dialog.waitFor({ state: 'detached' });
  }

  // 共有先に出てこない場合は文章をそのまま貼れる。端末のクリップボードには触れない。
  if (url === origin) {
    await addUrl.click();
    const paste = (text) =>
      target.evaluate((field, text) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', text);
        field.select();
        return !field.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
        );
      }, text);
    const link = 'https://trips.example/share?a=1&b=2#map';
    assert.equal(await paste(link + '\nhttps://trips.example/second'), true);
    assert.equal(await paste(link + '、https://trips.example/second'), true);
    assert.equal(await target.inputValue(), '');
    assert.equal(await paste('晴れた日に行きたい。\n「' + link + '」'), true);
    assert.equal(await target.inputValue(), link);
    assert.equal(await desc.inputValue(), '晴れた日に行きたい。');
    await desc.fill('自分で書いた文章');
    assert.equal(await paste('ほかの場所 https://trips.example/next'), true);
    assert.equal(await target.inputValue(), 'https://trips.example/next');
    assert.equal(await desc.inputValue(), '自分で書いた文章');
    await checkWidth();
    await cancel.click();
    await dialog.waitFor({ state: 'detached' });
    assert.equal(await cards.count(), 0);
    assert.deepEqual(visits, []);
  }

  await addUrl.click();
  const examples = tags.locator('.tag-pill');
  assert.deepEqual(await examples.allTextContents(), ['行きたい', '買いたい', '参考資料', '試したい']);
  assert.equal(await chips.count(), 0);
  await checkWidth();
  await examples.first().click();
  assert.deepEqual(await chips.allTextContents(), ['行きたい']);
  assert.equal(await examples.count(), 0);
  await chips.first().click();
  await input.fill('破棄するタグ');
  assert.equal(await examples.count(), 0);
  await input.press('Enter');
  await chips.waitFor();
  await cancel.click();
  await addUrl.click();
  assert.equal(await input.inputValue(), '');
  assert.equal(await chips.count(), 0);
  await target.fill('https://walks.example/guide');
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
  await save.click();
  await dialog.waitFor({ state: 'detached' });
  await article.waitFor();
  await page.reload();
  await checkCard(article, ['散歩', '写真', '参考資料'], 'walks.example');

  await addFile.click();
  const fileForm = dialog.locator('#cloud-file-form');
  await fileForm.locator('[name=url]').fill('https://drive.google.com/file/d/fixture-map/view');
  await fileForm.locator('[name=title]').fill('経路図.pdf');
  const suggestions = tags.locator('.tag-pill');
  assert.equal(await suggestions.filter({ hasText: '行きたい' }).count(), 0);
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
    const details = dialog.locator('.shared-details');
    const summary = details.locator('summary');
    const author = details.locator('[name=author]');
    const memo = dialog.locator('[name=memo]');
    const saveVisible = () =>
      save.evaluate((btn) => {
        const { top, bottom } = btn.getBoundingClientRect();
        return top >= 0 && bottom <= innerHeight;
      });
    await page.goto(origin + '/index.html#share=' + encodeURIComponent(share));
    await dialog.getByRole('heading', { name: '共有されたリンクを保存' }).waitFor();
    assert.equal(await author.isVisible(), false);
    assert.equal(await desc.isVisible(), false);
    assert.equal(await saveVisible(), true);
    assert.equal(await dialog.locator('input:focus, textarea:focus').count(), 0);
    await checkWidth();
    await summary.click();
    await author.fill('ひとまず入力');
    assert.equal(await desc.isVisible(), true);
    await checkWidth();
    await cancel.click();
    await dialog.waitFor({ state: 'detached' });
    assert.equal(await cards.count(), 2);

    // 設定のコピーボタンで得た文字列に、ショートカットと同じ形式で文章を1回だけエンコードして足す。
    // テスト用のブラウザ内でも、本物のクリップボードには書き込まない。
    if (page.viewportSize().width <= 600)
      await page.getByRole('button', { name: 'メニューを開く', exact: true }).click();
    await page.locator('.settings-button').click();
    await dialog.locator('#settings-tab-social').click();
    const withText = dialog.locator('.shortcut-guide');
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (text) => (window.shortcutValue = text) },
      });
    });
    await withText.getByRole('button', { name: '設定用URLをコピー', exact: true }).click();
    const prefix = await page.evaluate(() => window.shortcutValue);
    assert.equal(prefix, origin + '/index.html#share=&text=');
    assert.equal(prefix, await withText.locator('input').inputValue());
    assert.ok(await withText.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    const text = '北側の階段から';
    const iosUrl = share + '?a=1+2&b=3#spot';
    await page.goto(prefix + encodeURIComponent(text + '\n「' + iosUrl + '」'));
    await dialog.getByRole('heading', { name: '共有されたリンクを保存' }).waitFor();
    assert.equal(page.url(), origin + '/index.html');
    assert.equal(await target.inputValue(), iosUrl);
    assert.equal(await desc.inputValue(), text);
    await cancel.click();
    await dialog.waitFor({ state: 'detached' });
    await page.goto(
      origin + '/index.html#' + new URLSearchParams({ share: '', title, text: text + '\n' + share }),
    );
    await dialog.getByRole('heading', { name: '共有されたリンクを保存' }).waitFor();
    assert.equal(await target.inputValue(), share);
    assert.equal(await desc.inputValue(), text);
    assert.equal(await desc.isVisible(), true);
    assert.equal(await author.isVisible(), false);
    assert.equal(await saveVisible(), true);
    await memo.fill('天気がよい日に');
    await summary.click();
    await author.fill('街歩きの会');
    await summary.click();
    assert.equal(await saveVisible(), true);
    assert.deepEqual(visits, []);

    // 候補を選んだときに、区切りの前のタグは残し、最後の変換途中の語だけを置き換える。
    await input.fill('夜景，散');
    await suggestions.filter({ hasText: '散歩' }).click();
    assert.deepEqual(await chips.allTextContents(), ['夜景', '散歩']);
    assert.equal(await input.inputValue(), '');
    await screenshot('shared');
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
    await shared.getByRole('button', { name: 'ブックマークを編集' }).click();
    assert.equal(await dialog.locator('[name=author]').inputValue(), '街歩きの会');
    assert.equal(await memo.inputValue(), '天気がよい日に');
    assert.equal(await desc.inputValue(), text);
    await cancel.click();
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
  for (const viewport of [desktop, phone, narrowPhone]) {
    const page = await browser.newPage({
      locale: 'ja-JP',
      viewport,
      hasTouch: viewport !== desktop,
      isMobile: viewport !== desktop,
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
