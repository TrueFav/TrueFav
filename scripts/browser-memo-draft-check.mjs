// node scripts/browser-memo-draft-check.mjs [Web版フォルダー]
// 架空の保存領域で、編集中の下書きと確定したカードを別々に確認する。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(process.argv[2] || process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const origin = 'https://truefav.invalid';

async function records(page, count, memo) {
  // 画面の切り替えが書き込みより先に終わっても、トランザクション完了まで待つ。
  const result = await page.waitForFunction(
    ([expected, text]) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('truefav');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(['meta', 'posts'], 'readonly');
          const drafts = tx
            .objectStore('meta')
            .getAll(IDBKeyRange.bound('memo-draft:', 'memo-draft;', false, true));
          const posts = tx.objectStore('posts').getAll();
          tx.oncomplete = () =>
            resolve(
              drafts.result.length === expected &&
                (text === undefined || drafts.result[0]?.memo === text) && {
                  drafts: drafts.result,
                  posts: posts.result,
                },
            );
          tx.onabort = () => reject(tx.error);
          db.close();
        };
      }),
    [count, memo],
    { polling: 100 },
  );
  const value = await result.jsonValue();
  await result.dispose();
  return value;
}

async function check(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(8000);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice(1) || 'index.html';
    if (url.origin !== origin || !/^(?:(?:assets|icons)\/)?[\w-][\w.-]*$/.test(path)) {
      errors.push(url.href);
      return route.abort();
    }
    return route.fulfill({ path: resolve(root, path) });
  });
  const add = page.locator('.heading-actions .add-note');
  const modal = page.locator('dialog[open]');
  const note = modal.locator('#note-form');
  const title = note.locator('input[name=title]');
  const memo = note.locator('textarea[name=memo]');
  const card = page.locator('.post-grid .note-card');
  const edit = card.getByRole('button', { name: 'メモを編集', exact: true });
  const saved = (form) => form.locator('.memo-draft-status[data-state="saved"]').waitFor();
  const restore = modal.locator('.memo-draft-restore');
  const discard = modal.locator('.memo-draft-discard');
  // 保存操作の直後は復元や表の操作も止め、書き込み中の追加入力を失わない。
  await page.addInitScript(() => {
    window.addEventListener('submit', (event) => {
      if (event.target.querySelector('.memo-draft-status') && !event.target.inert)
        throw new Error('Memo form is still editable during save');
    });
  });
  async function finish(name) {
    await modal.getByRole('button', { name, exact: true }).click();
    await modal.waitFor({ state: 'detached' });
  }

  const firstTitle = '湖畔の散策';
  const body = '## 持ち物\n- [ ] 水筒\n- [ ] 青い栞';
  await page.goto(origin);
  await page.locator('.empty-state').waitFor();
  await add.click();
  await title.fill(firstTitle);
  await memo.fill(body);
  await saved(note);
  const sample =
    'UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoIAAgAAgA0JaACdLoB+AADsAD+8MQL/yC5YXXI1/8gP+QH/ID/+PIAAAA=';
  await note.locator('.tf-picker').setInputFiles({
    name: 'sample.webp',
    mimeType: 'image/webp',
    buffer: Buffer.from(sample, 'base64'),
  });
  const thumb = note.locator('.tf-thumb');
  await thumb.waitFor();
  const source = await thumb.getAttribute('src');
  await page.waitForFunction(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.open('truefav');
        req.onsuccess = () => {
          const media = req.result.transaction('meta').objectStore('meta').get('memo-draft-images:new-note');
          media.onsuccess = () => resolve(!!media.result);
          req.result.close();
        };
      }),
  );
  const pending = await records(page, 1, body);
  assert.equal(pending.drafts[0].title, firstTitle);
  assert.deepEqual(pending.posts, []);
  await page.reload();
  await add.click();
  await restore.waitFor();
  assert.equal(await title.inputValue(), '');
  assert.equal(await memo.inputValue(), '');
  await finish('キャンセル');

  // 通常版に下書きが残った状態でデモに切り替えても、読み出したり書き換えたりしない。
  await page.goto(origin + '/?demo=1');
  await page.locator('.post-grid .post-card').nth(23).waitFor();
  await add.click();
  assert.equal(await title.inputValue(), '');
  assert.equal(await memo.inputValue(), '');
  await memo.fill('デモ専用の文章');
  await note.locator('.markdown-preview').getByText('デモ専用の文章').waitFor();
  assert.equal(await note.locator('.memo-draft-status').count(), 0);
  assert.equal(await restore.isVisible(), false);
  assert.equal(await discard.isVisible(), false);
  await finish('保存する');
  assert.deepEqual(await records(page, 1), pending);

  await page.goto(origin);
  await page.locator('.empty-state').waitFor();
  await add.click();
  await restore.click();
  assert.equal(await title.inputValue(), firstTitle);
  assert.equal(await memo.inputValue(), body);
  assert.equal(await thumb.getAttribute('src'), source);
  assert.equal(await note.locator('.markdown-preview .markdown-task').count(), 2);
  await finish('保存する');
  await card.waitFor();
  const original = await records(page, 0);
  assert.equal(original.posts.length, 1);
  assert.equal(original.posts[0].title, firstTitle);
  assert.equal(original.posts[0].memo, body);
  assert.equal('data:image/webp;base64,' + original.posts[0].attachments.images[0].data, source);
  console.log('PASS', page.viewportSize().width, 'new note, reload, demo isolation, restore and save');

  await edit.click();
  assert.equal(await thumb.getAttribute('src'), source);
  await title.fill('未確定のタイトル');
  await memo.fill('まだ保存しない本文');
  await saved(note);
  await records(page, 1, 'まだ保存しない本文');
  await finish('閉じる');
  assert.deepEqual((await records(page, 1)).posts, original.posts);
  await edit.click();
  await restore.waitFor();
  assert.equal(await title.inputValue(), firstTitle);
  assert.equal(await memo.inputValue(), body);
  await discard.click();
  await restore.waitFor({ state: 'hidden' });
  await finish('キャンセル');
  assert.deepEqual(await records(page, 0), original);
  await page.reload();
  await edit.click();
  assert.equal(await title.inputValue(), firstTitle);
  assert.equal(await memo.inputValue(), body);
  assert.equal(await restore.isVisible(), false);
  await finish('キャンセル');
  console.log('PASS', page.viewportSize().width, 'discarding an edit preserves the original card');

  const article = 'https://truefav.invalid/test-article';
  const bookmark = modal.locator('#bookmark-form');
  const text = bookmark.locator('textarea[name=memo]');
  async function addUrl(url) {
    await page.locator('.heading-actions').getByRole('button', { name: 'URLを追加' }).click();
    await bookmark.locator('input[type=url]').fill(url);
  }
  await addUrl(article);
  await text.fill('**確認前**');
  await saved(bookmark);
  const pendingLink = await records(page, 1, '**確認前**');
  assert.equal(pendingLink.drafts[0].site, new URL(article).hostname);
  assert.ok(!JSON.stringify(pendingLink.drafts).includes(article));
  await finish('キャンセル');
  await page.reload();
  await card.waitFor();
  await addUrl(article);
  await restore.waitFor();
  assert.equal(await text.inputValue(), '');
  await restore.click();
  assert.equal(await text.inputValue(), '**確認前**');
  await finish('保存する');
  const articleMemo = page.locator('.post-grid .card-memo');
  await articleMemo.locator('.memo-text strong').waitFor();
  const withArticle = await records(page, 0);
  assert.equal(withArticle.posts.find((entry) => entry.url === article)?.memo, '**確認前**');
  await articleMemo.locator('.memo-edit').click();
  const inline = page.locator('.memo-editor');
  await inline.locator('textarea').fill('**確認済み**');
  await saved(inline);
  await inline.getByRole('button', { name: 'キャンセル', exact: true }).click();
  await articleMemo.locator('.memo-edit').click();
  await inline.locator('.memo-draft-restore').click();
  assert.equal(await inline.locator('textarea').inputValue(), '**確認済み**');
  await inline.getByRole('button', { name: '保存', exact: true }).click();
  await inline.waitFor({ state: 'detached' });
  const confirmed = await records(page, 0);
  assert.equal(confirmed.posts.length, 2);
  assert.equal(confirmed.posts.find((entry) => entry.url === article)?.memo, '**確認済み**');
  assert.deepEqual(errors, []);
  console.log('PASS', page.viewportSize().width, 'URL and inline memo drafts, no external requests');
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  for (const width of [1366, 390]) {
    const page = await browser.newPage({
      locale: 'ja-JP',
      viewport: { width, height: 900 },
      offline: true,
      serviceWorkers: 'block',
    });
    await check(page);
    await page.close();
  }
} finally {
  await browser.close();
}
