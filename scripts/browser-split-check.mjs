// 架空の認証・共有先だけを使い、設定から再起動後の承認までを確認する。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const site = 'https://truefav.github.io';
const worker = 'https://truefav-mcp.truefav.workers.dev';
const out = 'test-results/split';
mkdirSync(out, { recursive: true });
const note = (memo) => ({
  requestId: crypto.randomUUID(),
  createdAt: new Date().toISOString(),
  op: 'note',
  memo,
});
const first = note('本'.repeat(240) + '山の喫茶店'.repeat(1950) + '窓際の席が好き');
const next = note('旅'.repeat(239) + '📚' + '海辺の喫茶店'.repeat(1600) + '古い本棚が好き');

async function installPublisher(context, errors) {
  const code = 'a'.repeat(43);
  const token = 't'.repeat(43);
  const mock = { code, supported: false, calls: [], pending: [first], published: [] };
  let upload;
  let index;
  let parts;
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === site && /^\/(?:assets\/|icons\/)?[\w.-]+$/.test(url.pathname))
      return route.fulfill({ path: resolve('web-dist', url.pathname.slice(1)) });
    if (url.origin !== worker || !url.pathname.startsWith('/publisher/')) {
      if (url.origin !== site) errors.push(url.origin);
      return route.abort();
    }
    const headers = {
      'Access-Control-Allow-Origin': site,
      'Access-Control-Allow-Headers': 'content-type, authorization, x-truefav-upload, x-truefav-reuse',
      'Access-Control-Allow-Methods': 'POST',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const action = url.pathname.slice('/publisher/'.length);
    mock.calls.push(action);
    const reply = (json, status = 200) => route.fulfill({ headers, json, status });
    try {
      assert.equal(req.method(), 'POST');
      assert.equal(url.search, '');
      const body = req.postDataJSON();
      const auth = await req.headerValue('authorization');
      if (action === 'capabilities') {
        assert.equal(auth, null);
        assert.deepEqual(body, {});
        return reply({
          shareSource: true,
          shareDays: [7, 30, 90],
          ...(mock.supported && { split: 2 }),
          ...(mock.paged && { compact: true, paged: true, reuse: true }),
        });
      }
      assert.ok(mock.supported, '非対応の共有先に送信した');
      if (action === 'pair') {
        assert.equal(auth, null);
        assert.equal(body.code, code);
        assert.match(body.verifier, /^[\w-]{43}$/);
        return reply({ token });
      }
      assert.equal(auth, 'Bearer ' + token);
      if (action === 'suspend') {
        upload = undefined;
        return reply({ ok: true });
      }
      if (mock.failure?.action === action) {
        const { status } = mock.failure;
        mock.failure.count++;
        return reply({ error: 'private-test-error' }, status);
      }
      if (action === 'pending') {
        if (body.clock) return reply({ serverTime: Date.now() });
        const rows = mock.pending.filter((row) => !body.id || row.requestId === body.id);
        // 共有開始より前の依頼は発行元が確認できても自動反映しない。
        if (body.verify)
          return reply({ rows, serverTime: Date.now(), verified: rows.map((row) => row.requestId) });
        return reply({ rows });
      }
      if (action === 'remove') {
        mock.pending = mock.pending.filter((row) => row.requestId !== body.id);
        return reply({ ok: true });
      }
      if (action === 'split-start') {
        assert.equal(upload, undefined);
        upload = String(mock.published.length + 1).repeat(43);
        index = body;
        parts = [];
        return reply({ ok: true, upload });
      }
      assert.ok(upload);
      assert.equal(await req.headerValue('x-truefav-upload'), upload);
      if (action === 'split-finish') {
        assert.deepEqual(body, {});
        assert.equal(
          parts.filter(Boolean).length,
          index.version === 3 ? index.pages.length : index.parts.length,
        );
        mock.published.push({ index, parts });
        upload = undefined;
        return reply({ ok: true });
      }
      const match = action.match(/^split-part\/(\d|1[0-5])$/);
      assert.ok(match, action);
      const part = Number(match[1]);
      assert.equal(parts[part], undefined);
      const hash = index.version === 3 ? index.pages[part - 8].hash : index.parts[part];
      assert.equal(createHash('sha256').update(req.postDataBuffer()).digest('hex'), hash);
      parts[part] = body;
      return reply({ ok: true });
    } catch (error) {
      errors.push(error.message);
      return reply({}, 400);
    }
  });
  return mock;
}

function verify({ index, parts }, notes) {
  assert.equal(index.version, 2);
  assert.deepEqual(index.scope, {
    tag: '',
    all: true,
    files: false,
    memos: true,
    allowed: ['note'],
    source: 'web',
  });
  assert.deepEqual(index.details, { fullMemos: true, articles: true });
  assert.equal(index.items.length, notes.length);
  assert.equal(parts.length, notes.length ? 1 : 0);
  assert.equal(parts.flat().length, notes.length);
  for (const { memo } of notes) {
    const excerpt = memo.slice(0, 240).replace(/[\uD800-\uDBFF]$/, '');
    const row = index.items.find((item) => item.memo === excerpt);
    assert.equal(row?.kind, 'note');
    assert.equal(row.memoTruncated, true);
    assert.equal(row.part, 0);
    assert.ok(!JSON.stringify(index).includes(memo.slice(-6)));
    assert.deepEqual(
      parts[0].find((detail) => detail.id === row.id),
      { id: row.id, memo },
    );
  }
}

async function check(browser, width, large = false, paged = false) {
  const context = await browser.newContext({
    locale: 'ja-JP',
    serviceWorkers: 'block',
    viewport: { width, height: 850 },
  });
  const errors = [];
  const mock = await installPublisher(context, errors);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('dialog', (dialog) => dialog.accept());
  const box = page.locator('.mcp-remote');
  const stats = page.locator('.mcp-cloud-stats');
  const option = (id) => box.locator('#remote-' + id);
  const press = (name) => box.getByRole('button', { name, exact: true }).click();
  const open = async () => {
    if (!(await page.locator('.settings-button').isVisible()))
      await page.locator('.breadcrumbs button').first().click();
    await page.locator('.settings-button').click();
    await page.locator('#settings-tab-ai').click();
  };
  const shot = (name) =>
    page.screenshot({ path: out + '/' + width + '-' + name + '.png', animations: 'disabled' });
  const fit = async () =>
    assert.ok(await page.locator('.settings-dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 2));
  const approve = async (notes) => {
    const before = mock.published.length;
    await press('変更を確認');
    await stats.getByText(/確認が必要な変更 1件/).waitFor();
    await box.locator('.inbox-review .inbox-card').waitFor();
    assert.match(await box.locator('.inbox-sharing').innerText(), /先頭240文字.*更新後.*詳細.*全文/);
    assert.equal(mock.published.length, before);
    assert.equal(await box.locator('.inbox-add-share-tag').count(), 0);
    await fit();
    await press('反映する');
    await stats.getByText(/確認が必要な変更 0件/).waitFor();
    await stats.getByText(notes.length + ' / ' + notes.length, { exact: true }).waitFor();
    assert.equal(mock.pending.length, 0);
    assert.equal(mock.published.length, before + 1);
    verify(mock.published.at(-1), notes);
  };
  try {
    await page.goto(site + '/index.html');
    await page.locator('.empty-state').waitFor();
    if (paged) {
      // 隔離した空のブラウザで、実際に作った1件を雛形にしてページ境界まで埋める。
      await page.locator('.heading-actions .add-note').click();
      await page.locator('#note-form textarea[name=memo]').fill('テスト用の短いメモ');
      await page.locator('dialog[open]').getByRole('button', { name: '保存する', exact: true }).click();
      await page.locator('.note-card').first().waitFor();
      const records = Array.from({ length: 120 }, () => {
        const url = 'https://notes.truefav.invalid/' + crypto.randomUUID();
        return { url, id: 'web-' + createHash('sha256').update(url).digest('hex') };
      });
      await page.evaluate(async (rows) => {
        await new Promise((resolve, reject) => {
          const req = indexedDB.open('truefav');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('posts', 'readwrite'),
              store = tx.objectStore('posts');
            const existing = store.getAll();
            existing.onsuccess = () => {
              for (const row of rows) store.add({ ...existing.result[0], ...row });
            };
            tx.onabort = () => reject(tx.error);
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
          };
        });
      }, records);
      await page.reload();
      await page.locator('.note-card').first().waitFor();
      mock.paged = mock.supported = true;
      mock.pending = [];
    }
    if (large) {
      // 単独の大きなメモはカードを途中で分けず、通信前のプレビューで注意を出す。
      await page.locator('.heading-actions .add-note').click();
      await page.locator('#note-form textarea[name=memo]').fill('長いメモの見本'.repeat(7200));
      await page.locator('dialog[open]').getByRole('button', { name: '保存する', exact: true }).click();
      await page.locator('.note-card').first().waitFor();
    }
    await open();
    await page.locator('#ai-setup-note').click();
    await option('dropbox').waitFor();
    await option('code').fill(mock.code);
    await option('next').click();
    assert.equal(await box.locator('#remote-phixiv:checked').count(), 0);
    await box.getByRole('checkbox', { name: '検索用データを分割保存', exact: true }).waitFor();
    assert.equal(await option('split').isChecked(), false);
    assert.ok(await option('full-memos').isDisabled());
    await option('split').check();
    assert.ok(await option('full-memos').isDisabled());
    assert.equal(await option('articles').isChecked(), false);
    await option('memos').check();
    assert.equal(await option('full-memos').isChecked(), false);
    await option('full-memos').check();
    await option('articles').check();
    await option('all').check();
    await option('allow-note').check();
    assert.equal(await box.locator('[id^="remote-setup-auto-"]').count(), 0);
    await option('usage').filter({ hasText: '索引' }).filter({ hasText: '詳細' }).waitFor();
    const alert = option('usage').getByText(/サーバーの処理時間/);
    if (paged) {
      await option('usage').filter({ hasText: '索引の目次' }).waitFor();
      assert.deepEqual(mock.calls, []);
      await fit();
      // 初回の目次と更新時の分割ファイルのどちらでも、容量不足は通信エラーと区別する。
      const status = box.locator(':scope > [role="status"]');
      for (const [action, code, button] of [
        ['split-start', 507, '共有を開始'],
        ['split-start', 503, '今すぐ更新'],
        ['split-part/8', 507, '今すぐ更新'],
      ]) {
        // 一覧を開いたときの自動更新が重なっても、復旧を指定するまで同じ障害を返す。
        const previous = mock.calls.length;
        mock.failure = { action, status: code, count: 0 };
        await press(button);
        const expected =
          code === 507
            ? /Dropboxの空き容量が不足しています.*今すぐ更新/
            : /MCPサーバー側で処理できませんでした（HTTP 503）/;
        await status.filter({ hasText: expected }).waitFor();
        assert.doesNotMatch(await status.innerText(), /private-test-error/);
        assert.ok(mock.failure.count > 0);
        assert.ok(mock.calls.slice(previous).includes('suspend'));
        assert.equal(mock.published.length, 0);
        await fit();
      }
      mock.failure = undefined;
      await press('今すぐ更新');
      await stats.getByText('索引の目次', { exact: true }).waitFor();
      await stats.getByText('121 / 121', { exact: true }).waitFor();
      assert.equal(mock.calls.filter((action) => action === 'pair').length, 1);
      assert.doesNotMatch(await status.innerText(), /Dropboxの空き容量/);
      assert.equal(mock.published[0].index.version, 3);
      assert.deepEqual(
        mock.published[0].index.pages.map((page) => page.count),
        [120, 1],
      );
      assert.deepEqual(
        mock.published[0].parts.slice(8).map((part) => part.rows.length),
        [120, 1],
      );
      await fit();
      await shot('paged');
      assert.deepEqual(errors, []);
      console.log('Paged index preview and publish', width, 'OK');
      return;
    }
    if (large) {
      await alert.waitFor();
      await fit();
      await shot('size-warning');
      await option('full-memos').uncheck();
      await option('usage').filter({ hasText: '索引' }).waitFor();
      assert.equal(await alert.isVisible(), false);
      assert.deepEqual(mock.calls, []);
      assert.deepEqual(errors, []);
      console.log('Large share warning and local preview OK');
      return;
    }
    assert.equal(await alert.isVisible(), false);
    await fit();
    await shot('scope');
    assert.deepEqual(mock.calls, []);
    await press('共有を開始');
    await box.getByText(/このサーバーでは分割保存の対応を確認できません/).waitFor();
    assert.deepEqual(mock.calls, ['capabilities']);
    mock.supported = true;
    await press('共有を開始');
    await option('auto-apply').locator('summary').waitFor();
    const diagnostics = option('tool-diagnostics');
    assert(!(await diagnostics.evaluate((el) => el.open)));
    await diagnostics.locator('summary').click();
    await page.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text) => {
            window.copiedQuestion = text;
          },
        },
      }),
    );
    await option('copy-question').click();
    const copied = await page.evaluate(() => window.copiedQuestion);
    assert.equal(copied, await diagnostics.locator('textarea').inputValue());
    assert.match(copied, /get_statistics.*availableTools.*readVersion/);
    assert(!copied.includes(mock.code) && !copied.includes(first.memo));
    await fit();
    await diagnostics.locator('summary').click();
    assert.deepEqual(mock.calls, [
      'capabilities',
      'capabilities',
      'pair',
      'split-start',
      'split-finish',
      'pending',
    ]);
    verify(mock.published[0], []);
    await approve([first]);

    mock.pending = [next];
    const before = mock.calls.length;
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url() === worker + '/publisher/pending' &&
          response.request().method() === 'POST' &&
          response.request().postDataJSON().verify,
      ),
      page.reload(),
    ]);
    await page.locator('.post-card').first().waitFor();
    await open();
    await stats.getByText('1 / 1', { exact: true }).waitFor();
    // 起動時には新しい変更を確認するが、過去の依頼の反映や同じ内容の再送はしない。
    await page.waitForTimeout(1900);
    assert.deepEqual(mock.calls.slice(before), ['pending']);
    assert.equal(mock.pending.length, 1);
    await fit();
    await shot('restored');
    if (!(await box.evaluate((node) => node.open))) await box.locator('summary').first().click();
    await approve([first, next]);
    assert.deepEqual(errors, []);
    console.log('Split sharing', width, 'OK');
  } catch (error) {
    await shot('failure');
    console.error(mock.calls, errors, await stats.textContent().catch(() => ''));
    throw error;
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.TRUEFAV_CHROME });
try {
  for (const width of [1200, 375]) await check(browser, width);
  await check(browser, 375, true);
  for (const width of [1200, 375]) await check(browser, width, false, true);
} finally {
  await browser.close();
}
