// TrueFavの自動共有とAI受信箱を、試験用オリジンの非公開ファイルだけで確認する。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { chromium } from 'playwright';

const origin = 'https://truefav.example';
const automatic = process.argv.includes('--auto');
const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.TRUEFAV_CHROME,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  const page = await browser.newPage({
    locale: 'ja-JP',
    offline: true,
    serviceWorkers: 'block',
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const errors = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || !/^\/(?:assets\/|icons\/)?[\w.-]+$/.test(url.pathname)) return route.abort();
    return route.fulfill({ path: resolve(root, url.pathname.slice(1)) });
  });
  await page.addInitScript(() => {
    window.showSaveFilePicker = async ({ suggestedName }) => {
      const dir = await navigator.storage.getDirectory();
      return dir.getFileHandle(suggestedName, { create: true });
    };
  });
  await page.goto(origin + '/index.html');
  await page.locator('.empty-state').waitFor();
  await page.locator('.breadcrumbs button').first().click();
  await page.locator('.settings-button').click();
  await page.locator('#settings-tab-ai').click();
  const share = page.locator('.mcp-export');
  const inbox = page.locator('.mcp-inbox');
  const review = inbox.locator('.inbox-review > .inbox-card');
  const ready = inbox.locator(':scope > .inbox-body:not([inert])');
  const history = inbox.locator('.inbox-log .inbox-card');
  const saved = page.locator('.post-grid .note-card');
  const btn = (scope, name) => scope.getByRole('button', { name, exact: true });

  // ブラウザ内の検査用ファイルを隔離ディレクトリでMCPに渡し、実際に追記した行だけを受信側に戻す。
  const enqueue = async (name, args) => {
    const [shared, queue] = await page.evaluate(async () => {
      const folder = await navigator.storage.getDirectory();
      return Promise.all(
        ['truefav-mcp.jsonl', 'truefav-inbox.jsonl'].map(async (name) => {
          const file = await folder.getFileHandle(name);
          return (await file.getFile()).text();
        }),
      );
    });
    const tmp = mkdtempSync(join(tmpdir(), 'truefav-inbox-check-'));
    const source = join(tmp, 'shared.jsonl'),
      dest = join(tmp, 'inbox.jsonl');
    writeFileSync(source, shared);
    writeFileSync(dest, queue);
    let added;
    try {
      const input = [
        { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
        { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      ]
        .map((value) => JSON.stringify(value) + '\n')
        .join('');
      const reply = execFileSync(
        process.execPath,
        [
          'mcp/server.mjs',
          '--file',
          source,
          '--tag',
          'AI用',
          '--follow',
          '--memos',
          '--inbox',
          dest,
          '--allow-create',
          '--allow-replace',
        ],
        { input, encoding: 'utf8', windowsHide: true, timeout: 10000 },
      );
      const result = JSON.parse(reply.trim().split('\n').at(-1)).result;
      assert.equal(result.isError, false);
      assert.equal(JSON.parse(result.content[0].text).status, 'queued');
      assert.equal(readFileSync(source, 'utf8'), shared);
      const received = readFileSync(dest, 'utf8');
      assert.ok(received.startsWith(queue));
      added = received.slice(queue.length);
    } finally {
      unlinkSync(dest);
      unlinkSync(source);
      rmdirSync(tmp);
    }
    await page.evaluate(async (input) => {
      const dir = await navigator.storage.getDirectory();
      const file = await dir.getFileHandle('truefav-inbox.jsonl');
      const stream = await file.createWritable({ keepExistingData: true });
      await stream.seek((await file.getFile()).size);
      await stream.write(input);
      await stream.close();
    }, added);
    if (automatic && name === 'create_note') return;
    await btn(inbox, '変更を確認').click();
    await review.filter({ hasText: args.memo }).waitFor();
    await ready.waitFor();
  };
  // 自動更新が終わるまで待ち、MCPが読むのと同じ出力からカードのIDと版を取得する。
  const snapshot = async (expected) => {
    for (let attempt = 0; attempt < 80; attempt++) {
      const result = await page.evaluate(async (memo) => {
        const dir = await navigator.storage.getDirectory();
        let text;
        try {
          const file = await dir.getFileHandle('truefav-mcp.jsonl');
          text = await (await file.getFile()).text();
        } catch (error) {
          // 自動更新がファイルを置き換えた瞬間だけ、次の試行で新しいハンドルから読み直す。
          if (error.name === 'NotFoundError') return;
          throw error;
        }
        const rows = text
          .trim()
          .split('\n')
          .map((row) => JSON.parse(row));
        if (memo === null) return rows.at(-1).count === 0;
        if (rows.at(-1).count !== 1) return;
        const post = rows.find((row) => row.post)?.post;
        return post?.memo === memo && post;
      }, expected);
      if (result) return result;
      await new Promise((resolve) => setTimeout(resolve, 125));
    }
    assert.fail('共有ファイルの内容が更新されませんでした');
  };
  const confirm = async (button, expected, accept) => {
    let message;
    page.once('dialog', async (prompt) => {
      message = prompt.message();
      if (accept) await prompt.accept();
      else await prompt.dismiss();
    });
    await button.click();
    assert.match(message, expected);
    await ready.waitFor();
  };

  await share.locator('summary').click();
  assert.equal(await share.locator('#mcp-tag').inputValue(), 'AI用');
  await share.getByLabel('メモ', { exact: true }).check();
  await btn(share, '新しいファイルを選んで開始').click();
  await btn(share, '自動更新を停止').waitFor();
  await snapshot(null);
  await inbox.locator(':scope > summary').filter({ hasText: 'AIの変更履歴' }).click();
  await inbox.locator('.mcp-local-write > summary').click();
  const start = btn(inbox, '書き込み用ファイルを作る');
  await start.waitFor();
  assert.equal(await inbox.locator('input:checked').count(), 0);
  assert.ok(await start.isDisabled());
  await inbox.getByLabel('URLを追加 / メモを追加', { exact: true }).check();
  await inbox.getByLabel('メモを置き換え（毎回確認）', { exact: true }).check();
  if (automatic) await inbox.getByLabel('追加と追記は確認せずに反映する').check();
  await start.click();
  await btn(inbox, '変更を確認').waitFor();
  const args = await inbox.locator('code').innerText();
  assert.match(args, /--inbox .*truefav-inbox\.jsonl.*--allow-create.*--allow-replace/);
  assert.doesNotMatch(args, /--allow-tags|--allow-append/);

  const title = '週末の計画';
  const first = '湖まで電車で行く。';
  const next = '湖まで電車で行き、帰りに喫茶店へ寄る。';
  const apply = btn(review, '反映する');
  await enqueue('create_note', { title, memo: first, tags: ['AI用', '旅'] });
  if (!automatic) {
    assert.equal(await saved.count(), 0);
    assert.deepEqual(await review.locator('pre').allTextContents(), [first]);
    await apply.click();
  }
  await history.waitFor({ timeout: 22000 });
  await saved.filter({ hasText: first }).waitFor();
  const note = await snapshot(first);
  assert.equal(note.title, title);
  assert.deepEqual(note.tags, ['AI用', '旅']);

  await enqueue('replace_memo', { id: note.id, memo: next });
  assert.deepEqual(await review.locator('pre').allTextContents(), [first, next]);
  await review.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/notes/mcp-replace.png', animations: 'disabled' });
  await confirm(apply, /メモを置き換えますか/, false);
  assert.equal(await history.count(), 1);
  assert.equal(await review.count(), 1);
  assert.equal(await saved.locator('.post-text').textContent(), first);

  // 置換を保留したまま、共有タグのない追加依頼だけをまとめて承認する。
  const additions = ['時刻表を印刷する。', '双眼鏡を持参する。'];
  const held = '自転車を予約する。';
  if (!automatic) {
    for (const memo of [...additions, held]) await enqueue('create_note', { memo, tags: ['旅'] });
    const all = inbox.locator('.inbox-batch input.inbox-select-all');
    const batch = inbox.locator('.inbox-batch button.inbox-apply-selected');
    const selected = review.locator('input.inbox-select:checked');
    assert.equal(await review.count(), 4);
    assert.equal(await review.filter({ hasText: next }).locator('.inbox-select').count(), 0);
    assert.ok(await batch.isDisabled());
    await all.check();
    assert.equal(await selected.count(), 3);
    assert.equal(await review.locator('input.inbox-add-share-tag').count(), 3);
    assert.equal(await review.locator('input.inbox-add-share-tag:checked').count(), 0);
    await all.uncheck();
    assert.equal(await selected.count(), 0);
    assert.ok(await batch.isDisabled());
    await all.check();
    await review.filter({ hasText: held }).locator('input.inbox-select').uncheck();
    assert.ok(await all.evaluate((el) => el.indeterminate));
    assert.ok(await inbox.evaluate((el) => el.scrollWidth <= el.clientWidth + 2));
    await confirm(batch, /2件/, false);
    assert.equal(await selected.count(), 2);
    assert.equal(await review.count(), 4);
    assert.equal(await history.count(), 1);
    assert.equal(await saved.count(), 1);
    await confirm(batch, /2件/, true);
    await history.nth(2).waitFor();
    for (const text of additions) await saved.filter({ hasText: text }).waitFor();
    assert.equal(await saved.count(), 3);
    assert.equal(await review.count(), 2);
    assert.equal(await selected.count(), 0);
    assert.equal(await saved.filter({ hasText: held }).count(), 0);
    assert.deepEqual(await review.filter({ hasText: next }).locator('pre').allTextContents(), [first, next]);
    assert.equal((await snapshot(first)).id, note.id);
    await btn(review.filter({ hasText: held }), '見送る').click();
    await review.filter({ hasText: held }).waitFor({ state: 'detached' });
    assert.equal(await review.count(), 1);
    console.log('PASS: selected additions only, cancel and retry, replacement still requires approval.');
  }

  await confirm(apply, /メモを置き換えますか/, true);
  await history.nth(automatic ? 1 : 3).waitFor();
  await saved.filter({ hasText: next }).waitFor();
  const updated = await snapshot(next);
  assert.equal(updated.id, note.id);
  assert.notEqual(updated.updatedAt, note.updatedAt);

  await confirm(btn(inbox, 'まとめて取り消す'), automatic ? /2件取り消しますか/ : /4件取り消しますか/, true);
  await history.first().waitFor({ state: 'detached' });
  await saved.first().waitFor({ state: 'detached' });
  await snapshot(null);
  await btn(inbox, '変更を確認').click();
  await ready.waitFor();
  assert.equal(await review.count(), 0);
  await btn(inbox, '受信を停止').click();
  await start.waitFor();
  assert.equal(await inbox.locator('input:checked').count(), 0);
  await btn(share, '自動更新を停止').click();
  await btn(share, '新しいファイルを選んで開始').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.empty-state').getByRole('button', { name: 'ゴミ箱を開く' }).click();
  const trashed = page.locator('.trash-details');
  await trashed.filter({ hasText: first }).waitFor();
  const expected = automatic ? [first] : [first, ...additions];
  assert.deepEqual((await trashed.locator('p').allTextContents()).sort(), expected.sort());
  assert.deepEqual(errors, []);
  console.log('PASS: opt-in MCP inbox, review, replacement confirmation, undo, stop, trash and sharing.');
} finally {
  await browser.close();
}
