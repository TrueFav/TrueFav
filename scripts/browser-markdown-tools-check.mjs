// node scripts/browser-markdown-tools-check.mjs [Web版フォルダー]
// 架空のメモを使い、フォームと広い編集画面のショートカット・書式・改行・履歴を確認する。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

// 古いタイトルが別のメモで再利用されても、表示と移動先は最初に選んだメモを追う。
async function checkRenamedNote(page) {
  const add = page.locator('.heading-actions .add-note');
  const form = page.locator('#note-form');
  const title = form.locator('input[name=title]');
  const memo = form.locator('textarea[name=memo]');
  const card = (name) =>
    page.locator('.post-grid .note-card').filter({ has: page.getByRole('heading', { name, exact: true }) });
  const edit = (name) => card(name).getByRole('button', { name: 'メモを編集', exact: true }).click();
  async function save() {
    await memo.press('Control+Enter');
    await form.waitFor({ state: 'detached' });
  }
  async function create(name, text) {
    await add.click();
    await title.fill(name);
    await memo.fill(text);
    await save();
  }

  const original = '港の資料館';
  const renamed = '海辺の資料館';
  const source = card('旅のしおり');
  const links = source.locator('.markdown-body button');
  const raw = '[[港の資料館]] と [[港の資料館|集合場所]]';
  await create(original, '正門前に集合');
  await add.click();
  await title.fill('旅のしおり');
  await form.locator('[data-navigation=link]').click();
  const filter = form.locator('.markdown-link-picker input');
  await filter.fill(original);
  await filter.press('Enter');
  assert.equal(await memo.inputValue(), '[[港の資料館]]');
  await memo.press('End');
  await page.keyboard.insertText(' と [[港の資料館|集合場所]]');
  assert.equal(await memo.inputValue(), raw);
  await save();
  await links.last().waitFor();
  assert.deepEqual(await links.allTextContents(), [original, '集合場所']);

  await edit(original);
  await title.fill(renamed);
  await save();
  await source.getByRole('button', { name: renamed, exact: true }).waitFor();
  assert.deepEqual(await links.allTextContents(), [renamed, '集合場所']);
  await create(original, '別の建物');
  await page.reload();
  await card(renamed).waitFor();
  assert.deepEqual(await links.allTextContents(), [renamed, '集合場所']);
  assert.equal(await card(original).locator('.note-backlinks').count(), 0);

  const reader = page.locator('dialog[open]');
  await links.first().click();
  await reader.getByRole('heading', { name: renamed, exact: true }).waitFor();
  await reader.locator('.note-backlinks summary').click();
  await reader.locator('.note-backlink').filter({ hasText: '旅のしおり' }).click();
  await reader.getByRole('heading', { name: '旅のしおり', exact: true }).waitFor();
  await reader.getByRole('button', { name: '集合場所', exact: true }).click();
  await reader.getByRole('heading', { name: renamed, exact: true }).waitFor();
  assert.equal(await reader.locator('.markdown-body').textContent(), '正門前に集合');
  await reader.getByRole('button', { name: '閉じる', exact: true }).last().click();
  await edit('旅のしおり');
  assert.equal(await memo.inputValue(), raw, '参照元のMarkdownは編集しない');
  assert.deepEqual(await form.locator('.markdown-preview button').allTextContents(), [renamed, '集合場所']);
  await reader.getByRole('button', { name: 'キャンセル', exact: true }).click();

  await card(renamed).getByRole('button', { name: 'このメモを削除' }).click();
  await reader.getByRole('button', { name: 'ゴミ箱に移す', exact: true }).click();
  await card(renamed).waitFor({ state: 'detached' });
  await page.reload();
  await source.locator('.markdown-body').waitFor();
  await card(original).waitFor();
  assert.equal(await links.count(), 0, '削除した参照先の代わりに同名メモを開かない');
  assert.equal(await card(original).locator('.note-backlinks').count(), 0);
}

const root = resolve(process.argv[2] || process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const origin = 'https://tools.invalid';
const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  for (const width of [1366, 390, 320]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      locale: 'ja-JP',
      serviceWorkers: 'block',
      offline: true,
    });
    const errors = [];
    context.on('weberror', (e) => errors.push(e.error().message));
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin && /^\/(?:assets\/|icons\/)?[\w.-]+$/.test(url.pathname))
        return route.fulfill({ path: resolve(root, url.pathname.slice(1)) });
      errors.push(url.href);
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    await page.goto(origin + '/index.html');
    await page.locator('.empty-state').waitFor();
    if (width >= 390) {
      await checkRenamedNote(page);
      console.log('PASS', width, 'note rename, custom link labels, backlinks, reload and title reuse');
    }
    await page.locator('.heading-actions .add-note').click();
    const form = page.locator('#note-form');
    const input = page.locator('dialog[open] textarea[name=memo]');
    const tools = page.locator('dialog[open] .markdown-tools');
    const tool = (name) => tools.locator('[data-format="' + name + '"]');
    const preview = page.locator('dialog[open] .markdown-preview');
    const checkWidth = async () => {
      assert.equal(await tools.locator('button').count(), 9);
      assert.equal(await tool('table').getAttribute('title'), '表を追加');
      assert.equal(await tools.getByRole('button', { name: '表を追加' }).count(), 1);
      assert.ok(
        await tools.evaluate(
          (el) => new Set(Array.from(el.querySelectorAll('button'), (btn) => btn.offsetTop)).size === 1,
        ),
        '表もほかの書式と同じ行に表示する',
      );
      assert.ok(await tools.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      assert.ok(
        await page.evaluate(() =>
          [...document.querySelectorAll('dialog[open]')].every((d) => d.scrollWidth <= d.clientWidth + 1),
        ),
      );
    };
    const select = async (value) => {
      await input.fill(value);
      await input.evaluate((el) => el.select());
    };
    await checkWidth();
    await form.locator('input[name=title]').fill('京都の喫茶店');
    await input.fill('窓際の席');
    await input.press('Control+Enter');
    await form.waitFor({ state: 'detached' });
    await page.locator('.heading-actions .add-note').click();
    const navTool = (name) => page.locator('[data-navigation="' + name + '"]');
    const panel = page.locator('.markdown-navigation-panel');
    const find = panel.locator('.markdown-find input').first();
    const replacement = panel.locator('.markdown-find input').last();
    await select('お店');
    await navTool('link').click();
    const filter = panel.locator('.markdown-link-picker input');
    await filter.fill('京都');
    await filter.press('Enter');
    assert.equal(await input.inputValue(), '[[京都の喫茶店|お店]]');
    assert.equal(await preview.locator('button').textContent(), 'お店');
    await input.press('Control+z');
    assert.equal(await input.inputValue(), 'お店');
    await navTool('find').click();
    await find.fill('検索');
    await find.press('Escape');
    assert.ok(await form.isVisible());
    assert.ok(await panel.isHidden());
    await select('持ち物');
    await tool('table').click();
    assert.ok((await input.inputValue()).startsWith('持ち物\n\n|'));
    assert.ok(
      await preview
        .locator('.markdown-cell')
        .first()
        .evaluate((el) => el === document.activeElement),
    );
    await form.locator('.markdown-undo').click();
    assert.equal(await input.inputValue(), '持ち物');
    await select('散歩');
    await input.press('Control+b');
    assert.equal(await input.inputValue(), '**散歩**');
    assert.equal(await preview.locator('strong').textContent(), '散歩');
    await input.press('Control+z');
    assert.equal(await input.inputValue(), '散歩');
    await tool('italic').click();
    assert.equal(await preview.locator('em').textContent(), '散歩');
    await input.press('Control+z');
    await input.press('Control+k');
    assert.equal(await input.inputValue(), '[散歩](https://)');
    await page.keyboard.insertText('https://garden.example.org/');
    assert.equal(await preview.locator('a').getAttribute('href'), 'https://garden.example.org/');
    for (const [name, selector] of [
      ['heading', 'h1'],
      ['bullet', 'ul li'],
      ['number', 'ol li'],
      ['code', 'code'],
    ]) {
      await select('持ち物');
      await tool(name).click();
      assert.equal(await preview.locator(selector).textContent(), '持ち物');
    }
    await select('本\n地図');
    await tool('check').click();
    assert.equal(await input.inputValue(), '- [ ] 本\n- [ ] 地図');
    assert.equal(await preview.locator('input[type=checkbox]').count(), 2);
    await form.locator('.markdown-expand').click();
    await page.locator('dialog.markdown-workspace[open]').waitFor();
    await checkWidth();
    const source = '# 京都\n' + '本文\n'.repeat(100) + '~~~\n# 例\n~~~\n## **喫茶店**\n喫茶店';
    await input.fill(source);
    await navTool('outline').click();
    const headings = panel.locator('.markdown-navigation-list button');
    assert.equal(await headings.count(), 2);
    await headings.first().press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal(await input.evaluate((el) => el.selectionStart), source.indexOf('**喫茶店'));
    assert.ok(await input.evaluate((el) => el.scrollTop > 0));
    assert.ok(await preview.evaluate((el) => el.scrollTop > 0));
    await input.press('Control+f');
    await find.fill('喫茶店');
    assert.equal(await panel.locator('.markdown-find-state b').textContent(), '1 / 2');
    await find.press('Enter');
    assert.equal(await input.evaluate((el) => el.selectionStart), source.lastIndexOf('喫茶店'));
    await find.press('Shift+Enter');
    assert.equal(await input.evaluate((el) => el.selectionStart), source.indexOf('喫茶店'));
    await replacement.fill('カフェ');
    await replacement.press('Enter');
    assert.equal(await input.inputValue(), source.replace('喫茶店', 'カフェ'));
    await replacement.press('Escape');
    assert.ok(await page.locator('.markdown-workspace[open]').isVisible());
    await input.press('Control+z');
    assert.equal(await input.inputValue(), source);
    await navTool('find').click();
    await find.fill('喫茶店');
    await replacement.fill('$&');
    await checkWidth();
    await panel.getByRole('button', { name: 'すべて置換' }).click();
    assert.equal(
      await input.inputValue(),
      source.replaceAll('喫茶店', () => '$&'),
    );
    await find.press('Escape');
    await input.press('Control+z');
    assert.equal(await input.inputValue(), source);
    await input.fill('- [x] 本');
    await input.press('End');
    await input.press('Enter');
    assert.equal(await input.inputValue(), '- [x] 本\n- [ ] ');
    await input.press('Enter');
    assert.equal(await input.inputValue(), '- [x] 本\n');
    await input.press('Control+z');
    assert.equal(await input.inputValue(), '- [x] 本\n- [ ] ');
    await input.fill('3. 持ち物');
    await input.press('End');
    await input.press('Shift+Enter');
    assert.equal(await input.inputValue(), '3. 持ち物\n');
    await input.fill('```\n- 例');
    await input.press('End');
    await input.press('Enter');
    assert.equal(await input.inputValue(), '```\n- 例\n');
    await input.fill('1. 変換');
    await input.press('End');
    const ime = await input.evaluate((el) => {
      el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      const plain = el.dispatchEvent(
        new InputEvent('beforeinput', {
          bubbles: true,
          cancelable: true,
          inputType: 'insertLineBreak',
          isComposing: true,
        }),
      );
      el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
      return plain;
    });
    assert.ok(ime);
    assert.equal(await input.inputValue(), '1. 変換');
    await input.press('Enter');
    assert.equal(await input.inputValue(), '1. 変換\n2. ');
    await page.keyboard.insertText('次');
    await tool('bullet').click();
    assert.equal(await input.inputValue(), '1. 変換\n- 次');
    await input.press('Escape');
    assert.equal(await form.locator('textarea[name=memo]').inputValue(), '1. 変換\n- 次');
    assert.deepEqual(errors, []);
    await context.close();
    console.log('PASS', width, 'formatting, shortcuts, history, lists, IME and fenced code');
  }
} finally {
  await browser.close();
}
