// 外部サイト・認証・実ファイルを使わず、設定から共有失敗後の回復までを確認する。
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const site = 'https://truefav.github.io';
const worker = 'https://truefav-mcp.truefav.workers.dev';
const out = 'test-results/ai';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.TRUEFAV_CHROME });
try {
  for (const width of [1200, 375]) {
    const context = await browser.newContext({
      locale: 'ja-JP',
      serviceWorkers: 'block',
      viewport: { width, height: 850 },
    });
    const errors = [],
      calls = [],
      published = [];
    const note = (memo) => ({
      requestId: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      op: 'note',
      memo,
    });
    let pending = [note('共有するメモ'), note('手元だけのメモ')];
    let fail = false;
    let verify = false;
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
        'Access-Control-Allow-Headers': 'content-type, authorization',
        'Access-Control-Allow-Methods': 'POST',
      };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const action = url.pathname.split('/').at(-1);
      calls.push(action);
      const body = req.postDataJSON();
      const reply = (json, status = 200) => route.fulfill({ headers, json, status });
      if (action === 'capabilities') return reply({ shareDays: [7] });
      if (action === 'pair') return reply({ token: 't'.repeat(43) });
      // 時刻・発行元の照合に対応しない旧サーバーでも、確認してから反映できる。
      if (action === 'pending')
        return reply({
          rows: pending.filter((row) => !body.id || row.requestId === body.id),
          ...(verify && body.verify && { verified: [], serverTime: Date.now() }),
        });
      if (action === 'remove') pending = pending.filter((row) => row.requestId !== body.id);
      if (action === 'publish') {
        if (fail) return reply({}, 503);
        published.push(body);
      }
      if (!['remove', 'publish', 'suspend'].includes(action)) errors.push(action);
      return reply({ ok: true });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.accept());
    const shot = (state) =>
      page.screenshot({ path: out + '/' + width + '-' + state + '.png', animations: 'disabled' });
    const open = async () => {
      if (!(await page.locator('.settings-button').isVisible()))
        await page.locator('.breadcrumbs button').first().click();
      await page.locator('.settings-button').click();
      await page.locator('#settings-tab-ai').click();
    };
    const box = page.locator('.mcp-remote');
    const stats = page.locator('.mcp-cloud-stats');
    const press = (name) => box.getByRole('button', { name, exact: true }).click();
    const fit = async () =>
      assert.ok(
        await page.locator('.settings-dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 2),
      );
    try {
      await page.goto(site + '/index.html');
      await page.locator('.empty-state').waitFor();
      await open();
      await page.locator('#ai-setup-note').waitFor();
      await fit();
      await shot('intro');
      await page.locator('#ai-setup-note').click();
      await box.locator('#remote-dropbox').waitFor();
      await box.locator('#remote-code').fill('a'.repeat(43));
      await box.locator('#remote-next').click();
      await box.locator('#remote-usage').filter({ hasText: 'KiB' }).waitFor();
      // この試験の旧サーバーには、初期設定のままでも閲覧用リンクの対応確認を求めない。
      assert.equal(await box.locator('input[type=checkbox]:checked').count(), 0);
      await box.locator('#remote-memos').check();
      await box.locator('#remote-allow-note').check();
      assert.equal(await box.locator('[id^="remote-setup-auto-"]').count(), 0);
      await box.locator('#remote-days').selectOption('90');
      await fit();
      await shot('scope');
      assert.deepEqual(calls, []);
      await press('共有を開始');
      await box.getByText(/選択した期間の対応を確認/).waitFor();
      assert.deepEqual(calls, ['capabilities']);
      await box.locator('#remote-days').selectOption('7');
      await press('共有を開始');
      await stats.getByText(/変更は手動で確認します/).waitFor();
      await box.getByText(/自動反映を開始できませんでした/).waitFor();
      // 7日を選び直したときも共有元の対応を確認する。旧サーバーには種類を送らない。
      const initialCalls = ['capabilities', 'capabilities', 'pair', 'publish', 'pending'];
      assert.deepEqual(calls, initialCalls);
      assert.ok(!Object.hasOwn(published[0].scope, 'source'));
      assert.deepEqual(published[0].scope.allowed, ['note']);
      assert.ok(!Object.hasOwn(published[0].scope, 'phixiv'));
      assert.equal(published[0].scope.files, false);
      await box.getByText('Claudeとつなぐ', { exact: true }).click();
      await box.locator('a[href="https://claude.ai/customize/connectors"]').waitFor();
      await box.getByText(/自動登録（DCR）/).waitFor();
      await box.getByText(/新しいAI接続コード/).waitFor();
      await box.locator('#remote-invite-destination').filter({ hasText: 'claude.ai' }).waitFor();
      await fit();
      await shot('claude');
      assert.deepEqual(calls, initialCalls);
      await press('変更を確認');
      await stats.getByText(/確認が必要な変更 2件/).waitFor();
      const review = box.locator('.inbox-review');
      await review.locator('.inbox-select-all').check();
      assert.equal(await review.locator('.inbox-add-share-tag:checked').count(), 0);
      await review.locator('.inbox-add-share-tag').first().check();
      await fit();
      await shot('review');
      await review.locator('.inbox-apply-selected').click();
      await stats.getByText(/確認が必要な変更 0件/).waitFor();
      await stats.getByText('1 / 2', { exact: true }).waitFor();
      assert.equal(published.at(-1).items.length, 1);
      assert.equal(published.at(-1).items[0].memo, '共有するメモ');
      assert.ok(!JSON.stringify(published).includes('手元だけのメモ'));
      pending = [note('再試行のメモ')];
      await press('変更を確認');
      await review.locator('.inbox-add-share-tag').check();
      fail = true;
      await press('反映する');
      await box.getByText(/端末に保存しましたが/).waitFor();
      await stats.getByText('共有の更新に失敗しました').waitFor();
      assert.equal(pending.length, 0);
      assert.ok(calls.includes('suspend'));
      fail = false;
      await press('今すぐ更新');
      await stats.getByText('2 / 3', { exact: true }).waitFor();
      assert.equal(published.at(-1).items.filter((row) => row.memo === '再試行のメモ').length, 1);
      // 再起動時には旧サーバーでも照合を再試行する。以降はカードの閲覧だけで再送しない。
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
      const before = calls.length;
      // 編集画面では保存済みの内容だけを確認できる。設定画面への移動やクラウドへの再送は不要。
      for (const [memo, included] of [
        ['共有するメモ', true],
        ['手元だけのメモ', false],
      ]) {
        const card = page.locator('.post-grid .note-card').filter({ hasText: memo });
        await card.locator('.card-detail-open').click();
        const detail = page.locator('dialog.card-detail[open] .card-sharing');
        await detail.locator('summary').click();
        await detail.locator('.sharing-preview').waitFor();
        const access = detail.locator('.sharing-access');
        if (included) {
          // 「メモを追加」は新規作成のみ。すでに保存したカードを書き換える許可にはならない。
          assert.match(await access.innerText(), /読み取り専用/);
          assert.doesNotMatch(await access.innerText(), /メモを追加/);
        } else assert.equal(await access.count(), 0);
        await page.keyboard.press('Escape');
        await card.getByRole('button', { name: 'メモを編集', exact: true }).click();
        const panel = page.locator('#note-form .card-sharing');
        await panel
          .locator('summary')
          .filter({ hasText: included ? '共有対象' : '対象外' })
          .click();
        await panel.locator('.sharing-preview').waitFor();
        await page.locator('#note-form textarea').fill('未保存の下書き');
        assert.equal((await panel.innerText()).includes(memo), included);
        assert.ok(!(await panel.innerText()).includes('未保存の下書き'));
        await panel
          .locator('.sharing-help')
          .filter({ hasText: included ? /タイトルやマイタグ/ : /マイタグとして付け/ })
          .waitFor();
        if (!included) await panel.getByText(/共有用のマイタグ/).waitFor();
        assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 2));
        await shot(included ? 'card-included' : 'card-excluded');
        await page.locator('dialog[open]').getByRole('button', { name: '閉じる', exact: true }).click();
      }
      assert.equal(calls.length, before);
      await open();
      await stats.getByText('2 / 3', { exact: true }).waitFor();
      assert.ok(!(await page.locator('#ai-setup-note').isVisible()));
      await fit();
      await shot('summary');
      assert.equal(calls.length, before);
      pending = [note('共有タグなし')];
      await stats.locator('#remote-quick-review').click();
      await review.locator('.inbox-add-share-tag').waitFor();
      await press('反映する');
      await box.getByText(/共有範囲外のため/).waitFor();
      await stats.getByText('2 / 4', { exact: true }).waitFor();
      assert.ok(!JSON.stringify(published).includes('共有タグなし'));
      // 旧版の後に発行元の照合を始める。未確認の内容は自動反映せず、ベルで理由だけ伝える。
      const bell = page.locator('#notifications-open');
      const inbox = page.locator('.notification-sheet[open]');
      verify = true;
      pending = [note('確認が必要なテストメモ')];
      await page.reload();
      await bell.locator('.notification-count').filter({ hasText: /^2$/ }).waitFor();
      const reads = calls.filter((c) => c === 'pending').length;
      await bell.click();
      const held = inbox.locator('[data-issue=review]');
      await held.filter({ hasText: /発行元/ }).waitFor();
      assert.ok(!(await inbox.textContent()).includes('テストメモ'));
      assert.equal(await inbox.locator('[data-issue=applied]').count(), 1);
      assert.equal(
        calls.filter((c) => c === 'pending').length,
        reads,
        'opening the bell only reads device results',
      );
      await shot('notices');
      await held.click();
      await review.getByText('確認が必要なテストメモ', { exact: true }).waitFor();
      await press('反映する');
      await stats.getByText(/確認が必要な変更 0件/).waitFor();
      await page.keyboard.press('Escape');
      await bell.click();
      const history = inbox.locator('[data-issue=applied]');
      await history.waitFor();
      assert.equal(await held.count(), 0);
      await history.click();
      await page.locator('.mcp-inbox[open] .inbox-log').waitFor();
      const log = page.locator('.mcp-inbox[open]');
      const search = log.locator('.history-search');
      await search.fill('確認が必要なテストメモ');
      const found = log.locator('.inbox-log .inbox-card:visible');
      assert.equal(await found.count(), 1);
      const receipt = (await found.innerText()).match(/受付番号 ([a-f0-9]{8})/);
      assert(receipt);
      await search.fill(receipt[1].toUpperCase());
      assert.match(await found.innerText(), /確認が必要なテストメモ/);
      assert.equal(await log.getByRole('button', { name: 'まとめて取り消す' }).count(), 0);
      await fit();
      assert.deepEqual(errors, []);
      console.log(width, 'OK');
    } catch (error) {
      await shot('failure');
      console.error(calls, errors, await stats.textContent().catch(() => ''));
      throw error;
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
