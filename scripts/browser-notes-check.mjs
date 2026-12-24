// URLを持たないメモを、通信を遮断したWeb版と拡張の一時プロファイルで確認する。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const desktop = { width: 1366, height: 900 };
const phone = { width: 390, height: 844 };
const origin = 'https://truefav.invalid';
const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');

// チェック表示が変わった時点では保存中のことがある。対象のカードで本文全体の確定を待つ。
async function waitForCardMemo(page, card, expected) {
  const id = await card.locator('.card-checkbox input').inputValue();
  await page.waitForFunction(
    ([id, expected]) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('truefav');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('posts');
          const read = tx.objectStore('posts').get(id);
          tx.oncomplete = () => resolve(read.result?.memo === expected);
          tx.onabort = () => reject(tx.error);
          db.close();
        };
      }),
    [id, expected],
    { polling: 50 },
  );
  assert.equal(await page.locator('dialog[open], .memo-editor').count(), 0, '一覧の操作で編集を開かない');
  assert.equal(await card.locator('.card-checkbox input').isChecked(), false, 'カードは選択しない');
}

async function checkFolder(page) {
  await mkdir('test-results/notes', { recursive: true });
  const folder = await mkdtemp(resolve('test-results/notes/vault-'));
  const assets = resolve(folder, 'assets');
  const trip = resolve(folder, '旅');
  await mkdir(assets);
  await mkdir(trip);
  await mkdir(resolve(folder, '.obsidian'));
  const image = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 100;
    c.getContext('2d').fillRect(0, 0, 100, 100);
    return c.toDataURL().split(',')[1];
  });
  await writeFile(resolve(assets, 'map.png'), Buffer.from(image, 'base64'));
  await writeFile(resolve(folder, '.obsidian', 'secret.md'), 'テスト用の隠しファイル');
  await writeFile(resolve(folder, '地図.md'), '---\naliases: [集合場所]\n---\n**カフェ前**');
  await writeFile(
    resolve(trip, '散策.md'),
    '---\ntags: [休日]\n---\n[[集合場所|待ち合わせ]] #旅先\n\n![[../assets/map.png|80]]\n\n![外部画像](https://example.org/x.png)',
  );
  await page.locator('.settings-button').click();
  await page.locator('#settings-tab-data').click();
  await page.locator('#migration-source').selectOption('markdown');
  const [picker] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('#import-markdown-folder').click(),
  ]);
  await picker.setFiles(folder);
  const preview = page.locator('dialog.migration-preview[open]');
  await preview.waitFor();
  assert.equal(await preview.locator('.migration-counts strong').first().textContent(), '2');
  const tags = preview.locator('.migration-tags input');
  assert.equal(await tags.isChecked(), false);
  await tags.check();
  assert.match(await preview.textContent(), /画像を1枚/);
  await preview.locator('.dialog-footer .primary').click();
  await page.locator('#transfer-import-status[data-state=done]').waitFor();
  await page.reload();
  const card = page.locator('.post-grid .note-card').filter({ hasText: '散策' });
  const img = card.locator('.markdown-body img');
  await card.scrollIntoViewIfNeeded();
  await img.waitFor().catch(async (error) => {
    console.log(
      'Note preview',
      await card.evaluate((el) => ({
        rect: el.getBoundingClientRect().toJSON(),
        text: el.querySelector('.markdown-body')?.textContent,
        attachment: !!el.querySelector('.attached-preview'),
        images: el.querySelectorAll('img').length,
        dialogs: document.querySelectorAll('dialog[open]').length,
      })),
    );
    throw error;
  });
  await img.evaluate((el) => el.decode());
  assert.equal(await img.count(), 1);
  assert.equal(await img.getAttribute('width'), '80');
  assert.match(await img.getAttribute('src'), /^data:image\/webp;base64,/);
  assert.deepEqual(
    (await card.locator('.card-tags .tag-pill').allTextContents()).sort(),
    ['休日', '旅先'].sort(),
  );
  await card.locator('.markdown-body button').filter({ hasText: '待ち合わせ' }).click();
  await page.locator('dialog[open] strong').filter({ hasText: 'カフェ前' }).waitFor();
  const reader = page.locator('dialog[open]');
  await reader.locator('.note-backlinks summary').click();
  await reader.locator('.note-backlink').filter({ hasText: '散策' }).click();
  await reader.locator('.markdown-body button').filter({ hasText: '待ち合わせ' }).waitFor();
  await reader.getByRole('button', { name: '戻る', exact: true }).click();
  await reader.locator('strong').filter({ hasText: 'カフェ前' }).waitFor();
  await page.locator('dialog[open]').getByRole('button', { name: '閉じる', exact: true }).last().click();
  assert.equal(await page.getByText('テスト用の隠しファイル').count(), 0);
}

async function check(page, url) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (['notes.truefav.invalid', 'example.org'].includes(new URL(request.url()).hostname))
      errors.push('内部URLへの通信');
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
  const wide = page.locator('dialog.markdown-workspace[open]');
  const sourceInput = wide.locator('textarea[name=memo]');
  const wideSave = wide.locator('.markdown-save');
  async function expand(from) {
    await from.getByRole('button', { name: '広く編集' }).click();
    await sourceInput.waitFor();
    assert.ok(await sourceInput.evaluate((n) => document.activeElement === n));
    const left = await sourceInput.boundingBox();
    const right = await wide.locator('.markdown-preview').boundingBox();
    if (size.width > 800) {
      assert.ok(left.width > 400 && left.height > 400);
      assert.ok(left.x + left.width < right.x);
    } else {
      assert.ok(left.y + left.height < right.y);
    }
    await checkWidth();
  }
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
  if (!(await page.locator('.settings-button').isVisible()))
    await page.locator('.breadcrumbs button').first().click();
  await page.locator('.settings-button').click();
  const settings = page.locator('.settings-find input');
  await settings.fill('ロック');
  await settings.press('Enter');
  await page.locator('.settings-panel .profile-menu.settings-found').waitFor();
  await settings.fill('まとめて同期');
  assert.equal(await page.locator('.settings-match').count(), 0);
  await settings.fill('Google Drive');
  await settings.press('Enter');
  await page.locator('#provider-tab-googledrive[aria-selected=true]').waitFor();
  assert.doesNotMatch(await page.locator('#settings-panel').innerText(), /まとめて同期|旧形式の個別ファイル/);
  await settings.fill('Dropbox');
  await settings.press('Enter');
  await page.locator('#provider-tab-dropbox[aria-selected=true]').waitFor();
  assert.doesNotMatch(await page.locator('#settings-panel').innerText(), /まとめて同期|旧形式の個別ファイル/);
  await settings.fill('バックアップ');
  assert.equal(await page.locator('.settings-match').filter({ hasText: '保存容量の内訳' }).count(), 0);
  await settings.fill('サイズ');
  await settings.press('Enter');
  await page.locator('.storage-size.settings-found').waitFor();
  await settings.fill('設定に存在しない文字列');
  await settings.press('Escape');
  assert.equal(await settings.inputValue(), '');
  if (url.startsWith('chrome-extension:')) {
    await settings.fill('ＹｏｕＴｕｂｅ');
    await settings.press('Enter');
    await page.locator('[data-network=youtube].settings-found').waitFor();
  }
  await page.keyboard.press('Escape');
  await settings.waitFor({ state: 'detached' });
  if (url === origin && size.width > 800) {
    for (const width of [320, 390, 540, 610, 801, 960, 1080, 1440]) {
      await page.setViewportSize({ ...size, width });
      await checkWidth();
    }
    await page.setViewportSize(size);
  }
  await add.click();
  await modal.locator('.save-destination').filter({ hasText: 'メイン' }).waitFor();
  assert.equal(await form.locator('input[type=url]').count(), 0);
  assert.ok(await save.isDisabled());
  const undo = form.locator('.markdown-undo');
  const redo = form.locator('.markdown-redo');
  assert.ok(await undo.isDisabled());
  assert.ok(await redo.isDisabled());
  await memo.pressSequentially('alpha');
  await memo.press('Control+z');
  assert.equal(await memo.inputValue(), '', '連続入力はまとめて戻す');
  assert.ok(await save.isDisabled());
  await memo.press('Control+Shift+z');
  assert.equal(await memo.inputValue(), 'alpha');
  await memo.evaluate((n) => n.setSelectionRange(0, 5));
  await form.locator('.markdown-tools [data-format=bold]').click();
  assert.equal(await memo.inputValue(), '**alpha**');
  await undo.click();
  assert.equal(await memo.inputValue(), 'alpha');
  assert.deepEqual(await memo.evaluate((n) => [n.selectionStart, n.selectionEnd]), [0, 5]);
  await memo.press('Control+y');
  assert.equal(await memo.inputValue(), '**alpha**');
  await memo.press('Control+z');
  await memo.fill('別の下書き');
  assert.ok(await redo.isDisabled(), '新しい変更を加えたら古いやり直しは消す');
  await memo.fill('  \n ');
  await form.locator('.memo-draft-status[data-state="clean"]').waitFor({ state: 'attached' });
  assert.ok(await save.isDisabled());
  await expand(form);
  assert.ok(await wideSave.isDisabled());
  await sourceInput.fill('保存しない下書き');
  assert.ok(await wideSave.isEnabled());
  if (size.width > 800) {
    await page.mouse.click(2, 2);
    assert.ok(await wide.isVisible(), '余白を押しても編集中の画面を閉じない');
  }
  await sourceInput.press('Escape');
  assert.equal(await memo.inputValue(), '保存しない下書き');
  assert.ok(await memo.evaluate((n) => document.activeElement === n));
  await modal.getByRole('button', { name: 'キャンセル' }).click();
  await add.click();
  assert.equal(await memo.inputValue(), '');
  await form.locator('.memo-draft-discard').click();
  await form.locator('.memo-draft-status[data-state="clean"]').waitFor({ state: 'attached' });
  await memo.fill(firstText);
  await tags.fill('旅、スケッチ');
  await tags.press('Enter');
  await checkWidth();
  await shot('add');
  await save.click();
  await modal.waitFor({ state: 'detached' });
  await page.reload();
  await checkNote(firstText, ['旅', 'スケッチ']);
  assert.equal(await note.locator('.page-title').count(), 0);
  await edit.click();
  assert.equal(await title.inputValue(), '');
  await title.fill('メモ');
  await save.click();
  await modal.waitFor({ state: 'detached' });
  await note
    .locator('.page-title')
    .filter({ hasText: /^メモ$/ })
    .waitFor();
  await edit.click();
  assert.equal(await title.inputValue(), 'メモ');
  await title.fill('   ');
  await save.click();
  await modal.waitFor({ state: 'detached' });
  await note.locator('.page-title').waitFor({ state: 'detached' });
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
  await expand(form);
  await sourceInput.press('Control+Enter');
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
  // 既存のノートへのリンク、チェックリストの編集、外部画像を取りに行かないこと。
  await add.click();
  await title.fill('持ち物');
  const source =
    '# 荷物\n- [ ] **水筒**\n- [x] [[週末の予定|行き先]]\n\n![画像](https://example.org/private.jpg)\n\n|場所|時間|\n|---|---|\n|駅|9時|';
  await memo.fill(source);
  assert.equal(
    await form.locator('.markdown-controls input[type=checkbox]:not(.markdown-task input)').count(),
    0,
  );
  assert(await memo.isVisible());
  const preview = form.locator('.markdown-preview');
  assert.equal(await preview.locator('strong').textContent(), '水筒');
  assert.equal(await preview.locator('table').count(), 1);
  assert.equal(await preview.locator('img').count(), 0);
  await preview.locator('input[type=checkbox]').first().check();
  await preview.locator('input[type=checkbox]').first().press('Control+z');
  assert.equal(await memo.inputValue(), source);
  await redo.click();
  assert.ok(await preview.locator('input[type=checkbox]').first().isChecked());
  await checkWidth();
  await shot('markdown');
  assert.equal(await memo.inputValue(), source.replace('[ ]', '[x]'));
  await memo.evaluate((n) => n.setSelectionRange(2, 4));
  await expand(form);
  assert.deepEqual(await sourceInput.evaluate((n) => [n.selectionStart, n.selectionEnd]), [2, 4]);
  await shot('wide');
  await wide.getByRole('button', { name: '行き先', exact: true }).click();
  await page.locator('.markdown-reader .markdown-body').filter({ hasText: '夕焼け' }).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.markdown-reader').waitFor({ state: 'detached' });
  assert.equal(await sourceInput.inputValue(), source.replace('[ ]', '[x]'));
  await wideSave.click();
  await modal.waitFor({ state: 'detached' });
  await page.reload();
  const packing = note.filter({ hasText: '持ち物' });
  await packing.locator('.markdown-body').waitFor();
  const tasks = packing.locator('.markdown-task input');
  assert.equal(await tasks.count(), 2);
  assert.ok(await tasks.first().isChecked());
  await tasks.first().uncheck();
  await waitForCardMemo(page, packing, source);
  await page.reload();
  assert.equal(await tasks.first().isChecked(), false);
  assert.equal(await tasks.last().isChecked(), true, '別のチェック項目は変更しない');
  await tasks.first().press('Space');
  await waitForCardMemo(page, packing, source.replace('[ ]', '[x]'));
  await page.reload();
  assert.ok(await tasks.first().isChecked());
  // 最初の保存中に別の項目も切り替えた場合は、どちらも保存される。
  await tasks.evaluateAll((inputs) => inputs.forEach((input) => input.click()));
  await waitForCardMemo(page, packing, source.replace('[x]', '[ ]'));
  await page.reload();
  assert.equal(await tasks.first().isChecked(), false);
  assert.equal(await tasks.last().isChecked(), false);
  await tasks.evaluateAll((inputs) => inputs.forEach((input) => input.click()));
  await waitForCardMemo(page, packing, source.replace('[ ]', '[x]'));
  await page.reload();
  await packing.getByRole('button', { name: '行き先', exact: true }).click();
  await modal.locator('.markdown-body').filter({ hasText: '夕焼け' }).waitFor();
  await close.last().click();
  await packing.getByRole('button', { name: 'メモを編集', exact: true }).click();
  assert.equal(await memo.inputValue(), source.replace('[ ]', '[x]'));
  await memo.fill('**切符**');
  await expand(form);
  await wide.getByRole('button', { name: '表を追加' }).click();
  const cell = wide.locator('.markdown-cell').first();
  await cell.fill('駅');
  await cell.press('Escape');
  assert.ok(await wide.isVisible(), 'セル内のEscでエディタ全体を閉じない');
  assert.equal(await cell.inputValue(), '');
  await cell.fill('停車駅');
  await wide.locator('.markdown-undo').click();
  assert.equal(await cell.inputValue(), '');
  await wide.locator('.markdown-shrink').click();
  await redo.click();
  assert.ok((await memo.inputValue()).includes('停車駅'));
  const cells = preview.locator('.markdown-cell');
  assert.equal(await cells.count(), 4);
  const paste = (at, text) =>
    cells.nth(at).evaluate((field, tsv) => {
      const data = new DataTransfer();
      data.setData('text/plain', tsv);
      field.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      );
    }, text);
  await paste(0, '駅名\t出発\t予算\r\n東京駅\t9:00\t1000\r\n京都駅\t11:30\t=1+2\r\n');
  assert.equal(await cells.count(), 9);
  assert.equal(await cells.nth(8).inputValue(), '=1+2');
  await cells.nth(3).fill('東京');
  await cells.nth(3).press('Control+z');
  assert.equal(await cells.nth(3).inputValue(), '東京駅');
  assert.ok(await cells.nth(3).evaluate((n) => n === document.activeElement));
  await page.keyboard.press('Control+Shift+z');
  assert.equal(await cells.nth(3).inputValue(), '東京');
  await cells.nth(3).press('Tab');
  assert(await cells.nth(4).evaluate((n) => n === document.activeElement));
  await cells.nth(4).press('Enter');
  assert(await cells.nth(7).evaluate((n) => n === document.activeElement));
  await shot('table');
  await checkWidth();
  await preview.getByRole('button', { name: '行を追加' }).click();
  await preview.getByRole('button', { name: '列を追加' }).click();
  assert.equal(await cells.count(), 16);
  await form.getByRole('button', { name: '元に戻す', exact: true }).click();
  assert.equal(await cells.count(), 12);
  await cells.last().fill('3|4');
  assert((await memo.inputValue()).includes('3\\|4'));
  await memo.fill((await memo.inputValue()) + '\n\n- [ ] 行程を確認');
  await form.getByRole('button', { name: '表を追加' }).click();
  await cells.first().fill('乗車駅');
  await cells.last().fill('最後のセル');
  await preview.locator('input[type=checkbox]').check();
  const after = await memo.inputValue();
  for (const value of ['乗車駅', '最後のセル', '- [x] 行程を確認', '3\\|4'])
    assert(after.includes(value), value);
  await checkWidth();
  await save.click();
  await modal.waitFor({ state: 'detached' });
  await page.reload();
  await packing.waitFor();
  assert.equal(await packing.locator('.markdown-body strong').last().textContent(), '切符');
  assert.equal(await packing.locator('table').count(), 2);
  assert.equal(await packing.locator('td').last().textContent(), '最後のセル');
  await checkWidth();
  if (size.width > 800) await checkFolder(page);
  await page.locator('.heading-actions').getByRole('button', { name: 'URLを追加' }).click();
  const bookmark = page.locator('#bookmark-form');
  await bookmark.locator('input[type=url]').fill('https://truefav.invalid/test-article');
  const articleMemo = '**要確認**\n- [ ] 時刻表を読む';
  const completedMemo = articleMemo.replace('[ ]', '[x]');
  await bookmark.locator('textarea[name=memo]').fill(articleMemo);
  assert.equal(
    await bookmark.locator('.markdown-controls input[type=checkbox]:not(.markdown-task input)').count(),
    0,
  );
  assert.equal(await bookmark.locator('.markdown-preview strong').textContent(), '要確認');
  await expand(bookmark);
  await wideSave.click();
  await modal.waitFor({ state: 'detached' });
  await page.reload();
  const cardMemo = page.locator('.post-grid .card-memo');
  await cardMemo.locator('.memo-text strong').waitFor();
  const articleTask = cardMemo.locator('.markdown-task input');
  await articleTask.check();
  await waitForCardMemo(page, cards.filter({ has: page.locator('.card-memo') }), completedMemo);
  await page.reload();
  assert.ok(await articleTask.isChecked());
  assert.equal(await cardMemo.locator('.memo-text strong').textContent(), '要確認');
  await cardMemo.locator('.memo-edit').click();
  const inline = page.locator('.memo-editor');
  assert.equal(
    await inline.locator('.markdown-controls input[type=checkbox]:not(.markdown-task input)').count(),
    0,
  );
  assert.equal(await inline.locator('textarea').inputValue(), completedMemo);
  await expand(inline);
  await sourceInput.fill('**確認済み**');
  await sourceInput.press('Escape');
  assert.equal(await inline.locator('.markdown-preview strong').textContent(), '確認済み');
  await expand(inline);
  await wideSave.click();
  await inline.waitFor({ state: 'detached' });
  await page.reload();
  await cardMemo.waitFor();
  assert.equal(await cardMemo.locator('.memo-text strong').textContent(), '確認済み');
  console.log(
    'PASS Markdown editor, undo and redo, expanded view, link, preview and saved tasks, card mode',
    size.width > 800 ? 'and folder with local images, aliases, tags, hidden files' : '',
  );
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
