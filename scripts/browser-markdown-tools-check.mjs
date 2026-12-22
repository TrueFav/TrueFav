// node scripts/browser-markdown-tools-check.mjs [Web版フォルダー]
// 架空のメモを使い、フォームと広い編集画面のショートカット・書式・改行・履歴を確認する。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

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
