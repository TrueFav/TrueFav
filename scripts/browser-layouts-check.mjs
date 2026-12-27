// 空のプロファイル名を渡すと、Playwright が一時プロファイルを作成し終了時に片付ける。
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

const desktop = { width: 1366, height: 900 };
const phone = { width: 390, height: 844 };
const context = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), desktop);

try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const url = new URL('index.html', worker.url()).href;
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await mkdir('test-results', { recursive: true });

  const grid = page.locator('.post-grid');
  const cards = page.locator('.layout-switch button[data-layout="cards"]');
  const compact = page.locator('.layout-switch button[data-layout="compact"]');
  const selected = grid.locator('.post-card.selected');
  const memo = selected.locator('.memo-editor textarea');
  const draft = '週末にもう一度読む';

  async function expectLayout(id) {
    const pressed = page.locator('.layout-switch [aria-pressed=true]');
    assert.equal(await pressed.getAttribute('data-layout'), id);
    assert.equal(await grid.getAttribute('data-layout'), id === 'cards' ? null : id);
  }

  async function checkWidth(viewport, layout) {
    await page.setViewportSize(viewport);
    // 画面幅を変えた直後はサイドバーが移動中で一覧に重なる。
    if (viewport === phone) {
      await page.waitForFunction(() => document.querySelector('.sidebar').getBoundingClientRect().right <= 1);
    }
    await expectLayout(layout);
    const overflow = await page.evaluate(async () => {
      await document.fonts.ready;
      const parts = document.querySelectorAll('.collection-toolbar, .post-grid, .post-card, .memo-editor');
      return [document.documentElement, ...parts]
        .filter((node) => node.scrollWidth > node.clientWidth + 1)
        .map((node) => [node.className || node.tagName, node.scrollWidth, node.clientWidth]);
    });
    assert.deepEqual(overflow, [], `${viewport.width}px ${layout} の横はみ出し`);
    if (layout === 'compact') {
      assert.ok(
        await grid.evaluate((list) =>
          [...list.children].every((card) => Math.abs(card.offsetWidth - list.clientWidth) <= 1),
        ),
      );
    }
  }

  // 通常画面で架空のブックマークを作成し、選択中にメモを編集する。
  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  await expectLayout('cards');
  await page.locator('.empty-state .first-url').click();
  const form = page.locator('#bookmark-form');
  await form.locator('input[type=url]').fill('https://example.org/layout-test');
  await form.getByLabel('タイトル').fill('窓辺の小さな図書室');
  await form.locator('[name=memo]').fill('気になったこと');
  await page.getByRole('button', { name: '保存する', exact: true }).click();
  await form.waitFor({ state: 'detached' });
  await grid.locator('.card-checkbox input').click();
  await selected.locator('.memo-edit').click();
  await memo.fill(draft);

  // Tab で次のボタンに移り、スペースで切り替えても編集中のカードは残る。
  await cards.focus();
  await page.keyboard.press('Tab');
  assert.ok(await compact.evaluate((button) => button === document.activeElement));
  await page.keyboard.press('Space');
  for (const viewport of [desktop, phone]) {
    await checkWidth(viewport, 'compact');
    assert.ok(await selected.locator('.card-checkbox input').isChecked());
    assert.equal(await memo.inputValue(), draft);
  }
  await cards.press('Enter');
  await expectLayout('cards');
  assert.equal(await memo.inputValue(), draft);
  await compact.click();
  await memo.press('Control+Enter');
  await grid.getByText(draft, { exact: true }).waitFor();
  await page.reload();
  await grid.getByText(draft, { exact: true }).waitFor();
  await expectLayout('compact');

  // 本文だけのカードでも、チェックと実際の行が一致する。詳細・メモは対象外。
  const fields = page.locator('.visual-fields input');
  const size = page.locator('.card-size summary');
  await size.click();
  for (const id of ['gallery', 'moodboard']) {
    await page.locator('.layout-switch [data-layout="' + id + '"]').click();
    for (const [i, selector] of ['.author', '.page-title', '.card-tags'].entries()) {
      for (const shown of [true, false, true]) {
        await fields.nth(i).setChecked(shown);
        assert.equal(await grid.locator(selector).first().isVisible(), shown, selector);
        assert(await grid.getByText(draft, { exact: true }).isVisible());
      }
    }
  }
  await size.click();
  await compact.click();

  // デモでは普段の設定を読まず、再読み込み後に標準表示で始まる。
  await page.goto(url + '?demo=1');
  await grid.locator('.post-card').first().waitFor();
  for (const layout of ['cards', 'compact', 'gallery', 'moodboard']) {
    await page.locator('.layout-switch [data-layout="' + layout + '"]').click();
    for (const viewport of [desktop, phone]) {
      await checkWidth(viewport, layout);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: `test-results/layout-${layout}-${viewport.width}.png`,
        animations: 'disabled',
      });
    }
  }
  const open = grid.locator('.browse-images:visible');
  await open.first().click();
  const viewer = page.locator('.image-browser[open]');
  await viewer.locator('img').waitFor();
  const count = viewer.locator('.image-browser-controls > span');
  const before = await count.innerText();
  await page.keyboard.press('ArrowRight');
  assert.notEqual(await count.innerText(), before);
  await page.keyboard.press('ArrowLeft');
  assert.equal(await count.innerText(), before);
  await page.keyboard.press('Escape');
  await viewer.waitFor({ state: 'detached' });
  await page.locator('.card-size summary').click();
  await page.locator('.card-size [type=range]').fill('140');
  await checkWidth(phone, 'moodboard');
  // 後から縦に伸びたカードの隣には、次のカードが大きな空白なしに並ぶ。
  const mixed = await grid.evaluate(async (list) => {
    const cards = [...list.querySelectorAll('.post-card')];
    const wait = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    cards[0].style.minHeight = '1400px';
    await wait();
    const [tall, short, next] = cards.map((card) => card.getBoundingClientRect());
    cards[0].style.removeProperty('min-height');
    await wait();
    return {
      different: tall.left < short.left,
      same: short.left === next.left,
      gap: next.top - short.bottom,
    };
  });
  assert(mixed.different && mixed.same && mixed.gap >= 6 && mixed.gap <= 15, JSON.stringify(mixed));
  await checkWidth(desktop, 'moodboard');
  await page.locator('.card-size .reset-width').click();
  await page.reload();
  await grid.locator('.post-card').first().waitFor();
  await expectLayout('cards');
  await compact.click();
  await cards.click();
  await page.goto(url);
  await grid.getByText(draft, { exact: true }).waitFor();
  await expectLayout('compact');
  await cards.click();
  await page.reload();
  await grid.getByText(draft, { exact: true }).waitFor();
  await expectLayout('cards');
  assert.deepEqual(errors, []);
  console.log(
    'PASS: 1366px/390px, four layouts, width slider, image browsing, selection, notes and demo isolation.',
  );
} finally {
  await context.close();
}
