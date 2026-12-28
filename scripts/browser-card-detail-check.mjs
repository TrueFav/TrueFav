// 架空のメモと記事だけを使う。共有先や元ページへの通信を禁止し、一覧とエディタ両方からの復帰を検査する。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';
import { checkReadingPosition } from './reading-position-fixture.mjs';
const desktop = { width: 1366, height: 900 };
const phone = { width: 360, height: 780 };
const origin = 'https://truefav.invalid';
const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
async function check(page, url) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(5500);
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.link = text;
        },
      },
      configurable: true,
    }),
  );
  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  const shot = (name) =>
    page.screenshot({
      path: 'test-results/card-detail/' + page.viewportSize().width + '-' + name + '.png',
      animations: 'disabled',
    });
  const cards = page.locator('.post-grid .note-card');
  const note = (name) => cards.filter({ has: page.locator('.page-title', { hasText: name }) });
  const form = page.locator('#note-form');
  const editor = form.locator('textarea[name=memo]');
  const detail = page.locator('dialog.card-detail[open]');
  const box = detail.locator('.dialog-body');
  const text = detail.locator('textarea[name=memo]');
  const open = async (name) => note(name).locator('.card-detail-open').click();
  const edit = () => detail.locator('.detail-edit').click();
  const back = () => detail.locator('.detail-back').click();
  const close = () => detail.getByRole('button', { name: '閉じる', exact: true }).click();
  const save = async () => {
    await detail.locator('.detail-save').click();
    await detail.locator('.detail-read').waitFor();
  };
  async function add(name, memo) {
    await page.locator('.heading-actions .add-note').click();
    await form.locator('input[name=title]').fill(name);
    await editor.fill(memo);
    await page.locator('dialog[open]').getByRole('button', { name: '保存する', exact: true }).click();
    await note(name).waitFor();
  }
  async function width() {
    const overflow = await detail.evaluate((root) =>
      [
        root,
        ...root.querySelectorAll(
          '.dialog-heading,.dialog-body,.detail-main,.detail-layout,.detail-form,.detail-relations',
        ),
      ]
        .filter((n) => n.scrollWidth > n.clientWidth + 1)
        .map((n) => [n.className, n.clientWidth, n.scrollWidth]),
    );
    assert.deepEqual(overflow, []);
  }
  const first = '朝の散歩',
    second = '窓辺の喫茶店';
  const body =
    '川沿いを歩いて、開店に合わせて [[窓辺の喫茶店]] へ。\n\n## 持ち物\n- [ ] 文庫本\n- [x] 散歩の地図';
  await add(second, '土曜日は朝9時から。');
  await add(first, body);
  await open(first);
  await detail.locator('.detail-outgoing .detail-related').waitFor();
  await width();
  await shot('read');
  if (page.viewportSize().width > 760) {
    const expand = detail.locator('.detail-expand');
    await expand.click();
    assert.equal((await detail.boundingBox()).width, page.viewportSize().width);
    await expand.click();
  }
  await detail.locator('.card-pin').click();
  await detail.locator('.card-pin[aria-pressed=true]').waitFor();
  await detail.locator('.detail-copy').click();
  assert.match(await page.evaluate(() => window.link), /^\[\[truefav-card:[0-9a-f]+\]\]$/);
  await edit();
  const draft = body + '\n\n' + '原稿を編集中。\n'.repeat(23);
  await text.fill(draft);
  const place = await text.evaluate((t) => {
    t.setSelectionRange(4, 6);
    t.scrollTop = 48;
    return t.scrollTop;
  });
  await width();
  await shot('editor');
  await detail.locator('.markdown-preview button').filter({ hasText: second }).click();
  await detail.locator('.detail-title').filter({ hasText: second }).waitFor();
  await edit();
  await text.fill('土曜日は朝8時半から。');
  await detail.locator('input[name=tags]').fill('朝食');
  await save();
  await detail.locator('.detail-tags').filter({ hasText: '朝食' }).waitFor();
  assert.match(await detail.innerText(), /8時半/);
  assert.equal(
    await note(first)
      .locator('.post-text')
      .innerText()
      .then((v) => v.includes('原稿を編集中')),
    false,
  );
  await back();
  assert.equal(await text.inputValue(), draft);
  assert.deepEqual(await text.evaluate((t) => [t.selectionStart, t.selectionEnd, t.scrollTop]), [
    4,
    6,
    place,
  ]);
  await detail.locator('.detail-forward').click();
  await detail.locator('.note-backlinks summary').click();
  await detail.locator('.note-backlink').filter({ hasText: first }).click();
  assert.equal(await text.inputValue(), draft);
  await text.fill(body + '\n\n帰りにパンを買う。');
  await save();
  await detail.locator('.markdown-task input').first().check();
  await note(first).locator('.markdown-task input:checked').nth(1).waitFor();
  await close();
  await page.locator('dialog.card-detail').waitFor({ state: 'detached' });
  await note(first).getByRole('button', { name: 'メモを編集', exact: true }).click();
  const outerDraft = body + '\n未保存の外側';
  await editor.fill(outerDraft);
  await editor.evaluate((t) => t.setSelectionRange(2, 3));
  await form.locator('.markdown-preview button').filter({ hasText: second }).click();
  await edit();
  await text.fill('窓際の席は予約できます。');
  await save();
  await back();
  await page.locator('dialog.card-detail').waitFor({ state: 'detached' });
  assert.equal(await editor.inputValue(), outerDraft);
  assert.deepEqual(
    await editor.evaluate((t) => [t.selectionStart, t.selectionEnd, document.activeElement === t]),
    [2, 3, true],
  );
  await page.locator('dialog[open]').getByRole('button', { name: 'キャンセル', exact: true }).click();
  await page.reload();
  await open(second);
  assert.match(await detail.innerText(), /窓際の席/);
  assert.match(await note(first).innerText(), /帰りにパン/);
  await edit();
  await text.fill('破棄対象');
  page.once('dialog', (d) => d.dismiss());
  await close();
  assert.equal(await text.inputValue(), '破棄対象');
  page.once('dialog', (d) => d.accept());
  await close();
  await detail.waitFor({ state: 'detached' });
  // 元のURLやタイトルの上書きなしで、記事にも追記できる。
  const source = 'https://example.invalid/test-article?q=one#part';
  await page.locator('.heading-actions').getByRole('button', { name: 'URLを追加' }).click();
  const bookmark = page.locator('#bookmark-form');
  await bookmark.locator('input[type=url]').fill(source);
  await bookmark.locator('textarea[name=memo]').fill('**営業時間**');
  await page.locator('dialog[open]').getByRole('button', { name: '保存する', exact: true }).click();
  const article = page.locator('.post-grid .bookmark-card:not(.note-card) .card-detail-open');
  await article.click();
  const title = await detail.locator('.detail-title').textContent();
  assert.equal(await detail.locator('.detail-external').getAttribute('href'), source);
  await detail.locator('.copy-url').click();
  assert.equal(await page.evaluate(() => window.link), source);
  await edit();
  assert.equal(await text.inputValue(), '**営業時間**');
  await text.fill('**木曜定休**');
  await save();
  await close();
  await page.reload();
  await article.click();
  assert.equal(await detail.locator('.detail-title').textContent(), title);
  assert.equal(await detail.locator('.detail-external').getAttribute('href'), source);
  assert.match(await detail.locator('.detail-read').innerText(), /木曜定休/);
  await close();
  // 検索結果の順は内部リンクの履歴から独立。前のカードに戻ると閲覧位置も復元する。
  const longTitle = '長い読み物';
  await add(longTitle, '散歩の記録\n\n'.repeat(80));
  if (page.viewportSize().width > 760) {
    await page.locator('.recent-open').click();
    await page.locator('.recent-start').click();
    await page.locator('.recent-stop').waitFor();
    await page.locator('.recent-cards').evaluate((node) => node.closest('dialog').close());
  }
  await open(longTitle);
  const scroll = await box.evaluate((node) => ((node.scrollTop = 184), node.scrollTop));
  assert.ok(scroll > 0);
  await page.keyboard.press('ArrowRight');
  await detail.locator('.detail-external').waitFor();
  assert.equal(await detail.locator('.detail-back').isDisabled(), true);
  await detail.locator('.browse-previous').click();
  await detail.locator('.detail-title').filter({ hasText: longTitle }).waitFor();
  assert.equal(await box.evaluate((node) => node.scrollTop), scroll);
  await edit();
  assert.equal(await detail.locator('.browse-cards').count(), 0);
  await page.keyboard.press('ArrowLeft');
  await text.waitFor();
  await close();
  if (page.viewportSize().width > 760) {
    await page.reload();
    await page.locator('.recent-open').click();
    await page.locator('.recent-card').first().filter({ hasText: longTitle }).click();
    await detail.locator('.detail-title').filter({ hasText: longTitle }).waitFor();
    await close();
    await page.locator('.recent-open').click();
    page.once('dialog', (prompt) => prompt.accept());
    await page.locator('.recent-stop').click();
    await page.locator('.recent-start').waitFor();
    assert.equal(await page.locator('.recent-card').count(), 0);
  }
  await page.reload();
  await open(longTitle);
  await edit();
  await detail.locator('input[name=title]').fill('');
  await save();
  assert.equal(await detail.locator('.detail-title').count(), 0);
  assert.equal(await detail.locator('.detail-heading').evaluate((h) => document.activeElement === h), true);
  await width();
  await close();
  await page.reload();
  const untitled = cards.filter({ hasText: '散歩の記録' });
  await untitled.locator('.card-detail-open').click();
  assert.equal(await untitled.locator('.page-title').count(), 0);
  await detail.locator('.detail-read').waitFor();
  assert.equal(await detail.locator('.detail-title').count(), 0);
  assert.doesNotMatch(await detail.innerText(), /notes\.truefav\.invalid/);
  await edit();
  assert.equal(await detail.locator('input[name=title]').inputValue(), '');
  await detail.locator('input[name=title]').fill(longTitle);
  await save();
  assert.equal(await detail.locator('.detail-title').innerText(), longTitle);
  await close();
  // 外部へのリンク操作は通常の本文だけに付け、内部参照のコピーと区別する。
  const destination = 'https://example.org/read?a=1&b=2#part';
  await add('本文のリンク', destination);
  const linked = note('本文のリンク');
  assert.equal(await linked.locator('.markdown-body a').getAttribute('href'), destination);
  await linked.locator('.copy-url').click();
  assert.equal(await page.evaluate(() => window.link), destination);
  await open('本文のリンク');
  await detail.locator('.detail-copy').click();
  assert.match(await page.evaluate(() => window.link), /^\[\[truefav-card:/);
  await detail.locator('.copy-url').click();
  assert.equal(await page.evaluate(() => window.link), destination);
  await width();
  await close();
  assert.equal(await note(first).locator('.copy-url').count(), 0);
  // 外部の応答はテスト内で置き換える。一覧・詳細を開くだけでは読み込まない。
  const player = 'https://www.tiktok.com/player/v1/123?autoplay=0&description=1&music_info=1';
  const embeds = [];
  await page.route('https://www.tiktok.com/**', (route) => {
    embeds.push(route.request().url());
    return route.fulfill({ contentType: 'text/html', body: '<p>Sample</p>' });
  });
  await page.locator('.heading-actions').getByRole('button', { name: 'URLを追加' }).click();
  await bookmark.locator('input[type=url]').fill('https://www.tiktok.com/@artist/photo/123?share=private');
  await page.locator('dialog[open]').getByRole('button', { name: '保存する', exact: true }).click();
  const clip = page.locator('.post-grid .bookmark-card').filter({ has: page.locator('.tiktok-open') });
  await clip.waitFor();
  for (const from of [clip, detail]) {
    if (from === detail) await clip.locator('.card-detail-open').click();
    const preview = from.locator('.tiktok-open');
    await preview.waitFor();
    assert.equal(await page.locator('.player-frame').count(), 0);
    assert.deepEqual(embeds, []);
    await preview.click();
    const modal = page.locator('.tiktok-dialog[open]');
    await modal.frameLocator('.tiktok-frame').getByText('Sample').waitFor();
    assert.deepEqual(embeds.splice(0), [player]);
    assert.equal(
      await modal.locator('.dialog-footer a').getAttribute('href'),
      'https://www.tiktok.com/@artist/photo/123',
    );
    await modal.getByRole('button', { name: '閉じる', exact: true }).click();
    await modal.waitFor({ state: 'detached' });
  }
  await width();
  await close();
  await checkReadingPosition(page);
  assert.deepEqual(errors, []);
  console.log(
    'PASS',
    new URL(url).protocol,
    page.viewportSize().width,
    'detail, pin, copy, draft isolation, cursor, tags, checkboxes, back/forward, cancel and restart',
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
      colorScheme: viewport === phone ? 'dark' : 'light',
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
